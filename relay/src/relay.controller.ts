import { Controller, Get, Inject, Logger, Options, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';

import { AgentHub } from './agent-hub.service';
import { RELAY_CONFIG, RelayConfig } from './config';
import { corsHeaders, idPrefix, parseRoute, relayError, RelayErrorCode } from './core/http';
import { ByteBudget, clientAddress, uploadBytes } from './core/limits';
import { outcomeOf, RelayMetrics } from './metrics';

/**
 * The app's side: `POST /v1/agents/{agentId}/e2e` with the sealed body the
 * app would send to the agent's own `/api/e2e`. The answer comes back with
 * the same status semantics: 200 and the sealed answer, or the agent's
 * plain refusal (`{"code": "E2E_…"}`), or the relay's own (`RELAY_…`).
 */
@Controller()
export class RelayController {
  private readonly logger = new Logger('relay');
  /** Request bodies still arriving, over all callers: slow uploads must not add up to the relay's memory. */
  private readonly uploads: ByteBudget;

  constructor(
    @Inject(AgentHub) private readonly hub: AgentHub,
    @Inject(RelayMetrics) private readonly metrics: RelayMetrics,
    @Inject(RELAY_CONFIG) private readonly config: RelayConfig,
  ) {
    this.uploads = new ByteBudget(uploadBytes(config.limits));
  }

  @Get('healthz')
  health(): { ok: true } {
    return { ok: true };
  }

  @Options('v1/agents/:agentId/e2e')
  preflight(@Req() req: Request, @Res() res: Response): void {
    res.set(corsHeaders(req.headers.origin, this.config.limits.corsOrigins)).status(204).end();
  }

  @Post('v1/agents/:agentId/e2e')
  async call(@Param('agentId') agentId: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const started = Date.now();
    res.set(corsHeaders(req.headers.origin, this.config.limits.corsOrigins));
    res.set('cache-control', 'no-store');
    const route = parseRoute(`/v1/agents/${agentId}/e2e`);
    if (route?.kind !== 'call') {
      return this.refuse(res, 'RELAY_NOT_FOUND', agentId, 0, started);
    }
    if (!this.hub.isOnline(route.agentId)) {
      req.resume(); // nothing to keep the body for
      return this.refuse(res, 'RELAY_AGENT_OFFLINE', agentId, 0, started);
    }
    const body = await readBody(req, this.config.limits.maxRequestBytes, this.uploads);
    if (body === 'busy') {
      return this.refuse(res, 'RELAY_BUSY', agentId, 0, started);
    }
    if (body === 'too large') {
      return this.refuse(res, 'RELAY_TOO_LARGE', agentId, 0, started);
    }
    if (body === null || body.length === 0) {
      return this.refuse(res, 'RELAY_BAD_REQUEST', agentId, 0, started);
    }
    // The caller's address for its own share of the agent's buckets (review M1); from the trusted proxy header only with TRUST_PROXY.
    const caller = clientAddress(req.headers, req.socket.remoteAddress, this.config.limits.trustProxy);
    const result = await this.hub.call(route.agentId, body, caller);
    if (result.kind === 'error') {
      return this.refuse(res, result.code, agentId, body.length, started);
    }
    const ms = Date.now() - started;
    this.metrics.call(outcomeOf(null, result.status), body.length, result.body.length, ms);
    this.logger.debug(`call ${idPrefix(agentId)} ${result.status} in=${body.length} out=${result.body.length} ${ms}ms`);
    res
      .status(result.status)
      .type(result.status === 200 ? 'application/octet-stream' : 'application/json')
      .send(Buffer.from(result.body.buffer, result.body.byteOffset, result.body.byteLength));
  }

  private refuse(res: Response, code: RelayErrorCode, agentId: string, bytesIn: number, started: number): void {
    const { status, body } = relayError(code);
    const ms = Date.now() - started;
    this.metrics.call(outcomeOf(code, status), bytesIn, 0, ms);
    this.logger.debug(`call ${idPrefix(agentId)} ${code} in=${bytesIn} ${ms}ms`);
    if (!res.headersSent) {
      res.status(status).type('application/json').send(body);
    }
  }
}

/**
 * The raw body, at most `limit` bytes; stops reading (and says so) past it.
 * What has arrived counts against `uploads`; when that is full, the largest
 * unfinished body gives way ("busy"), so stalled ones keep no call out.
 */
function readBody(req: Request, limit: number, uploads: ByteBudget): Promise<Uint8Array | 'too large' | 'busy' | null> {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    req.resume();
    return Promise.resolve('too large');
  }
  return new Promise((resolve) => {
    let chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const holder = { evict: () => end('busy') };
    const end = (result: Uint8Array | 'too large' | 'busy' | null) => {
      if (!done) {
        done = true;
        chunks = [];
        uploads.release(size, holder);
        resolve(result);
      }
    };
    req.on('data', (chunk: Buffer) => {
      if (done) {
        return;
      }
      if (size + chunk.length > limit) {
        end('too large');
      } else if (!uploads.reserve(chunk.length, holder)) {
        end('busy');
      } else {
        size += chunk.length;
        chunks.push(chunk);
      }
    });
    req.on('end', () => end(new Uint8Array(Buffer.concat(chunks))));
    req.on('error', () => end(null));
    // An upload cut off in the middle ends with neither on every Node version.
    req.on('close', () => end(null));
  });
}
