import { request } from 'node:http';
import { connect, Socket } from 'node:net';

import {
  answerChallenge,
  decodeFrame,
  encodeFrame,
  encodePushRequest,
  FrameType,
  generateKeyPair,
  relayAgentId,
  RelayClose,
} from '@kubernanny/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import { AgentHub } from '../src/agent-hub.service';
import { RunningRelay, startRelay } from '../src/bootstrap';
import { MAX_CONTROL_QUEUE } from '../src/core/agent-link';

/**
 * Peers that make the relay hold memory without sending much themselves:
 * asking without reading the answers, answering in empty parts, uploading
 * without finishing, registering from ever new addresses of one /64.
 */
describe('hostile peers', () => {
  let relay: RunningRelay;
  const sockets: { terminate(): void }[] = [];

  afterEach(async () => {
    for (const s of sockets.splice(0)) {
      s.terminate();
    }
    await relay.close();
    for (const key of Object.keys(process.env).filter((k) => k.startsWith('RELAY_') || k === 'TRUST_PROXY')) {
      delete process.env[key];
    }
  });

  const start = async (env: Record<string, string> = {}) => {
    Object.assign(process.env, env);
    relay = await startRelay({ port: 0, metricsPort: 0, logger: false });
  };

  /** Registers an agent; `onCall` gets the id of each call. */
  async function agent(onCall?: (id: number, ws: WebSocket) => void, headers: Record<string, string> = {}) {
    const keys = generateKeyPair();
    const id = relayAgentId(keys.publicKey);
    const ws = new WebSocket(`ws://127.0.0.1:${relay.port}/v1/agents/${id}/ws`, { headers });
    sockets.push(ws);
    await new Promise<void>((resolve, reject) => {
      ws.on('error', reject);
      ws.on('close', (code) => reject(new Error(String(code))));
      ws.on('message', (data: Buffer, binary: boolean) => {
        if (!binary) {
          return;
        }
        const frame = decodeFrame(new Uint8Array(data));
        if (frame.type === FrameType.Challenge) {
          ws.send(answerChallenge(keys, frame.payload, `ws://127.0.0.1:${relay.port}`));
        } else if (frame.type === FrameType.Ready) {
          resolve();
        } else if (frame.type === FrameType.Call) {
          onCall?.(frame.callId, ws);
        }
      });
    });
    return { id, ws };
  }

  const post = async (id: string, body: Uint8Array<ArrayBuffer> = new Uint8Array(100)) => {
    const res = await fetch(`http://127.0.0.1:${relay.port}/v1/agents/${id}/e2e`, { method: 'POST', body });
    return res.status === 200 ? '200' : ((await res.json()) as { code: string }).code;
  };

  /** The relay's own socket for `id`, and what it holds unsent. */
  const side = (id: string) =>
    (relay.app.get(AgentHub) as unknown as { agents: Map<string, { socket: WebSocket }> }).agents.get(id)?.socket;

  /** The net.Socket below a WebSocket, which keeps the errors ws swallows. */
  // eslint-disable-next-line no-underscore-dangle -- ws has no public way to it
  const rawOf = (ws: WebSocket) => (ws as unknown as { _socket: Socket })._socket;

  /** `message` as a client's WebSocket frame on the wire; a mask of zeros leaves the payload as it is. */
  function clientFrame(message: string | Uint8Array): Buffer {
    const payload = Buffer.from(message as Uint8Array);
    const opcode = typeof message === 'string' ? 0x81 : 0x82;
    const length = payload.length < 126 ? [payload.length] : [126, payload.length >> 8, payload.length & 0xff];
    return Buffer.concat([Buffer.from([opcode, 0x80 | length[0]!, ...length.slice(1), 0, 0, 0, 0]), payload]);
  }

  /**
   * Stops reading, then sends `message` `times` times. In blocks of 5000:
   * a write per message piles up thousands of tiny buffers, which the CI's
   * kernel refuses with EINVAL, and the peer is gone before the test is.
   */
  async function flood(ws: WebSocket, message: string | Uint8Array, times: number) {
    const raw = rawOf(ws);
    raw.pause();
    const perBlock = 5000;
    const block = Buffer.concat(Array<Buffer>(perBlock).fill(clientFrame(message)));
    for (let sent = 0; sent < times && raw.writable; sent += perBlock) {
      await new Promise((r) => raw.write(block, r));
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  it('queues one pong for a peer that pings without reading', async () => {
    await start();
    const { id, ws } = await agent();
    const socket = side(id)!;
    // Why the relay lost the peer, should it: a bare "undefined" told nothing.
    const ended: string[] = [];
    for (const [name, end] of [
      ['relay', socket],
      ['peer', ws],
    ] as const) {
      rawOf(end).on('error', (err) => ended.push(`${name}: ${err.message}`));
      end.on('close', (code) => ended.push(`${name}: closed ${code}`));
    }
    let most = 0;
    const timer = setInterval(() => (most = Math.max(most, socket.bufferedAmount)), 1);
    // More than the kernel's buffers take (a pong is 6 bytes on the wire).
    await flood(ws, 'ping', 2_000_000);
    clearInterval(timer);
    expect(most).toBeLessThan(1024);
    expect(ended).toEqual([]);
    expect(side(id)).toBeDefined();
  }, 60_000);

  it('cuts off an agent that asks for results and never reads them', async () => {
    await start();
    const { id, ws } = await agent();
    const socket = side(id)!;
    const push = encodePushRequest(1, {
      token: 'cXVpdGUtYS10b2tlbg:APA91b-test',
      platform: 'android',
      keyId: 'a',
      sealed: 'AAAA',
    } as never);
    // The kernel takes the first few hundred KiB; after that every answer waits in the relay.
    await flood(ws, push, 400_000);
    expect(socket.bufferedAmount).toBeLessThan(MAX_CONTROL_QUEUE * 64);
    expect(socket.readyState).not.toBe(WebSocket.OPEN);
    expect(await post(id)).toBe('RELAY_AGENT_OFFLINE');
  }, 30_000);

  it('ends the connection of an agent that answers in empty parts', async () => {
    await start();
    const { id, ws } = await agent((callId, s) => s.send(encodeFrame(FrameType.ReplyChunk, callId)));
    const closed = new Promise<number>((r) => {
      ws.on('close', r);
    });
    expect(await post(id)).toBe('RELAY_AGENT_OFFLINE');
    expect(await closed).toBe(RelayClose.Protocol);
  });

  it('charges tiny parts as more than their bytes', async () => {
    // 1 MiB for one agent: about a thousand parts, however small they are.
    await start({ RELAY_MAX_INFLIGHT_BYTES: String(4 * 1024 * 1024) });
    let sent = 0;
    const { id } = await agent((callId, s) => {
      for (; sent < 3000; sent++) {
        s.send(encodeFrame(FrameType.ReplyChunk, callId, Uint8Array.of(1)));
      }
    });
    expect(await post(id)).toBe('RELAY_BUSY');
  });

  it('refuses a call to an agent that is not there before its body has arrived', async () => {
    await start();
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        {
          port: relay.port,
          method: 'POST',
          path: `/v1/agents/${relayAgentId(generateKeyPair().publicKey)}/e2e`,
          headers: { 'content-length': 60_000 },
        },
        (res) => {
          resolve(res.statusCode!);
          req.destroy();
        },
      );
      req.on('error', reject);
      req.write(Buffer.alloc(100));
    });
    expect(status).toBe(503);
  });

  it('unfinished uploads share one budget, and a small call still gets through', async () => {
    // Uploads together: 256 KiB (four of the largest requests).
    await start({ RELAY_MAX_INFLIGHT_BYTES: String(1024 * 1024) });
    const { id } = await agent((callId, s) =>
      s.send(encodeFrame(FrameType.ReplyEnd, callId, Uint8Array.of(0, 200, 1))),
    );
    const answers: string[] = [];
    const uploads = await Promise.all(
      Array.from(
        { length: 12 },
        () =>
          new Promise<Socket>((resolve) => {
            const socket = connect(relay.port, '127.0.0.1', () => {
              socket.write(`POST /v1/agents/${id}/e2e HTTP/1.1\r\nhost: x\r\ncontent-length: 65000\r\n\r\n`);
              socket.write(Buffer.alloc(60_000), () => resolve(socket));
            });
            socket.on('data', (d) => answers.push(d.toString().split('\r\n')[0]!));
            socket.on('error', () => undefined);
          }),
      ),
    );
    sockets.push(...uploads.map((s) => ({ terminate: () => void s.destroy() })));
    await new Promise((r) => setTimeout(r, 200));
    expect(answers.length).toBeGreaterThanOrEqual(8);
    expect(await post(id)).toBe('200');
  });

  it('counts the addresses of one /64 as one', async () => {
    await start({ TRUST_PROXY: 'x-real-ip', RELAY_MAX_AGENTS_PER_IP: '2' });
    await agent(undefined, { 'x-real-ip': '2001:db8:1:2::1' });
    await agent(undefined, { 'x-real-ip': '2001:db8:1:2::2' });
    await expect(agent(undefined, { 'x-real-ip': '2001:db8:1:2:ffff::3' })).rejects.toThrow();
    await agent(undefined, { 'x-real-ip': '2001:db8:1:3::1' });
  });
});
