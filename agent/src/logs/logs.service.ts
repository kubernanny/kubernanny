import type { Principal } from '../auth/devices.service';
import { podOwner } from '../checks/pods.check';
import type { Issue, LogContext } from '../checks/types';
import type { Config } from '../config';
import type { Detected } from '../discovery/discovery';
import { ForbiddenError, NotFoundError } from '../http/errors';
import { t } from '../i18n/text';
import type { FullPod, Inventory } from '../inventory/inventory';
import { type KubeClient, KubeError } from '../kube/kube-client';
import { podLogTail } from '../kube/pod-log';
import { Logger } from '../logger';
import { ServiceHttp } from '../modules/service-proxy';
import { logSafe } from '../util/log-safe';
import { LogLine, LogPage, logql, page, PAGE_LINES, parseKubeletLog, parseLoki, WINDOWS } from './log-lines';

const enc = encodeURIComponent;
/** The newest lines and bytes read per container from the kubelet: enough for a window, bounded for a pod that logs a lot. */
const KUBELET_TAIL = { lines: 5000, keep: 512 * 1024 };
/** At most this many pods are read per request, so a DaemonSet on 50 nodes costs 10 reads, not 50. */
const MAX_PODS = 10;

export interface LogQuery {
  /** Search text, case-insensitive. */
  q?: string;
  /** `error`, `warn` or anything else for all. */
  level?: string;
  /** Only lines older than this (ISO): the next page. */
  before?: string;
  /** Window in minutes, one of WINDOWS; the context of a problem starts at its own `from` instead. */
  minutes?: number;
}

export interface LogFeatures {
  /** Logs around an open problem can be read (LOGS_CONTEXT and the `logs` action on). */
  context: boolean;
  /** Any workload's logs with search (LOGS_BROWSE and the `logs` action on). */
  browse: boolean;
  /** Where lines come from: Loki when found, else the kubelet (running containers only). */
  source: 'loki' | 'kubernetes';
  /** Base of links into Grafana Explore, and its Loki data source; absent without a known Grafana address. */
  grafana?: { url: string; datasource: string };
}

/**
 * Grafana as the phone reaches it: GRAFANA_URL, else the first https address
 * of the detected Grafana's ingress. None in the demo, whose Grafana is made
 * up: no link that leads nowhere.
 */
export function grafanaLink(config: Config, detected: Detected[]): string | undefined {
  if (config.demo) {
    return undefined;
  }
  if (config.grafanaUrl) {
    return config.grafanaUrl;
  }
  const det = detected.find((d) => d.entry.id === 'grafana');
  return (det?.links.find((l) => l.url.startsWith('https://')) ?? det?.links[0])?.url.replace(/\/+$/, '');
}

export interface BrowseWorkload {
  namespace: string;
  kind: string;
  name: string;
  pods: number;
}

/**
 * Reads logs for the app: around an open problem (the pods the issue names,
 * from the agent's own inventory) and, when switched on, of any workload.
 * Loki when there is one (also lines of pods that are gone), else the
 * kubelet through the API server (running and previous containers only).
 * Every read is in the audit log with the device that asked.
 */
export class LogsService {
  private readonly logger = new Logger('Logs');

  constructor(
    private readonly kube: KubeClient,
    private readonly config: Config,
    private readonly state: () => { inv: Inventory; detected: Detected[] },
    private readonly findIssue: (id: string) => Issue | undefined,
    private readonly logsActionOn: () => boolean,
  ) {}

  features(): LogFeatures {
    const on = this.logsActionOn();
    const grafana = grafanaLink(this.config, this.state().detected);
    return {
      context: on && this.config.logsContext !== false,
      browse: on && this.config.logsBrowse === true,
      source: this.loki() ? 'loki' : 'kubernetes',
      ...(grafana ? { grafana: { url: grafana, datasource: this.config.grafanaLokiDatasource ?? 'loki' } } : {}),
    };
  }

  /** The issue's own log context, or one made from its `logs` actions (a crashing workload's pods). */
  static contextOf(issue: Issue): LogContext | null {
    if (issue.logs && issue.logs.pods.length > 0) {
      return issue.logs;
    }
    const actions = issue.actions.filter((a) => a.type === 'logs');
    const first = actions[0];
    if (!first || first.type !== 'logs') {
      return null;
    }
    return {
      namespace: first.namespace,
      pods: [...new Set(actions.map((a) => (a.type === 'logs' ? a.pod : '')).filter(Boolean))],
      from: '',
    };
  }

  async context(issueId: string, query: LogQuery, who: Principal): Promise<LogPage> {
    if (!this.features().context) {
      throw new ForbiddenError({ code: 'LOGS_OFF', message: t('error.logsContextOff') });
    }
    const issue = this.findIssue(issueId);
    const ctx = issue ? LogsService.contextOf(issue) : null;
    if (!ctx) {
      throw new NotFoundError();
    }
    this.logger.log(`logs around ${logSafe(issueId)} read by "${who.name}" (${who.id})`);
    const now = Date.now();
    // From 10 minutes before the problem's window (or the last hour) to now.
    const start = Date.parse(ctx.from) || now - 60 * 60_000;
    return this.read(ctx.namespace, ctx.pods, query, start - 10 * 60_000, now);
  }

  workloads(): BrowseWorkload[] {
    if (!this.features().browse) {
      throw new ForbiddenError({ code: 'LOGS_OFF', message: t('error.logsBrowseOff') });
    }
    const byOwner = new Map<string, BrowseWorkload>();
    for (const p of this.state().inv.pods) {
      const o = podOwner(p);
      const ns = p.metadata.namespace ?? 'default';
      const key = `${ns}/${o.kind}/${o.name}`;
      const w = byOwner.get(key) ?? { namespace: ns, kind: o.kind, name: o.name, pods: 0 };
      w.pods++;
      byOwner.set(key, w);
    }
    return [...byOwner.values()].sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name));
  }

  async search(
    target: { namespace: string; kind: string; name: string },
    query: LogQuery,
    who: Principal,
  ): Promise<LogPage> {
    if (!this.features().browse) {
      throw new ForbiddenError({ code: 'LOGS_OFF', message: t('error.logsBrowseOff') });
    }
    // The pods come from the inventory; the request only chooses among them.
    const pods = this.podsOf(target);
    if (pods.length === 0) {
      throw new NotFoundError();
    }
    this.logger.log(
      `logs of ${logSafe(`${target.namespace}/${target.kind}/${target.name}`)} read by "${who.name}" (${who.id})${
        query.q ? `, search ${logSafe(query.q, 200)}` : ''
      }`,
    );
    const now = Date.now();
    const minutes = WINDOWS.includes(query.minutes as (typeof WINDOWS)[number]) ? query.minutes! : 60;
    return this.read(
      target.namespace,
      pods.map((p) => p.metadata.name),
      query,
      now - minutes * 60_000,
      now,
      pods,
    );
  }

  private podsOf(target: { namespace: string; kind: string; name: string }): FullPod[] {
    return this.state().inv.pods.filter((p) => {
      if (p.metadata.namespace !== target.namespace) {
        return false;
      }
      const o = podOwner(p);
      return o.kind === target.kind && o.name === target.name;
    });
  }

  private async read(
    namespace: string,
    podNames: string[],
    query: LogQuery,
    from: number,
    to: number,
    pods?: FullPod[],
  ): Promise<LogPage> {
    const before = Date.parse(query.before ?? '');
    const end = Number.isFinite(before) ? Math.min(to, before - 1) : to;
    const loki = this.loki();
    const names = podNames.slice(0, MAX_PODS);
    if (loki) {
      const params = new URLSearchParams({
        query: logql(namespace, names, query.q),
        start: `${from}000000`,
        end: `${end}000000`,
        // Twice a page: the level filter runs here, afterwards.
        limit: String(PAGE_LINES * 2),
        direction: 'backward',
      });
      const body = await loki.get<unknown>(`/loki/api/v1/query_range?${params}`);
      const { lines, more } = page(parseLoki(body), query);
      return { source: 'loki', lines, more, from: new Date(from).toISOString(), to: new Date(end).toISOString() };
    }
    const inv = pods ?? this.state().inv.pods.filter((p) => p.metadata.namespace === namespace);
    const all: LogLine[] = [];
    let failure: unknown;
    let read = 0;
    for (const name of names) {
      const pod = inv.find((p) => p.metadata.name === name);
      const containers = pod?.spec?.containers?.map((c) => c.name) ?? [undefined];
      for (const container of containers.slice(0, 4)) {
        try {
          const text = await podLogTail(
            this.kube,
            `/api/v1/namespaces/${enc(namespace)}/pods/${enc(name)}/log`,
            {
              sinceSeconds: String(Math.max(1, Math.ceil((Date.now() - from) / 1000))),
              ...(container ? { container } : {}),
            },
            KUBELET_TAIL,
          );
          read++;
          all.push(...parseKubeletLog(text, name, containers.length > 1 ? container : undefined));
        } catch (err) {
          // A container that has not started (400) or a pod gone meanwhile (404) has no lines to show.
          if (!(err instanceof KubeError && (err.status === 400 || err.status === 404))) {
            failure ??= err;
          }
        }
      }
    }
    if (failure && read === 0) {
      throw failure; // nothing could be read: not the same as "no lines"
    }
    const window = all
      .filter((l) => Date.parse(l.time) <= end && Date.parse(l.time) >= from)
      .sort((a, b) => b.time.localeCompare(a.time));
    const { lines, more } = page(window, query);
    return { source: 'kubernetes', lines, more, from: new Date(from).toISOString(), to: new Date(end).toISOString() };
  }

  /** LOKI_URL, else the detected Loki: a gateway on 80 when there is one, else the service on 3100. */
  private loki(): ServiceHttp | null {
    if (this.config.lokiUrl) {
      return ServiceHttp.direct(this.kube, this.config.lokiUrl);
    }
    if (this.config.disabledModules?.includes('loki')) {
      return null;
    }
    const det = this.state().detected.find((d) => d.entry.id === 'loki');
    if (!det) {
      return null;
    }
    const gateway = det.services.find((s) => s.metadata.name.endsWith('-gateway'));
    if (gateway) {
      return ServiceHttp.forService(this.kube, gateway, [80, 'http']);
    }
    const svc = det.services
      .filter((s) => !s.metadata.name.includes('headless') && !s.metadata.name.includes('memberlist'))
      .find((s) => s.spec?.ports?.some((p) => p.port === 3100));
    return svc ? ServiceHttp.forService(this.kube, svc, [3100]) : null;
  }
}
