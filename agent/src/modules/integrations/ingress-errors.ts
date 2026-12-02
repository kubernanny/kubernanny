import { Issue, IssueFact } from '../../checks/types';
import { t, Text } from '../../i18n/text';
import type { Inventory } from '../../inventory/inventory';
import { Prometheus } from '../service-proxy';
import { Stat } from '../types';
import { backendHealth, backendOf } from './ingress-backend';

/**
 * 5xx share per route of an ingress controller over the last 15 minutes,
 * shared by the Traefik and ingress-nginx integrations.
 *
 * Only routes with real traffic count: at least MIN_REQUESTS requests and
 * MIN_ERRORS server errors in the window. On a quiet homelab a single bot
 * asking a stopped app would otherwise read as "50 % errors".
 *
 * - warning above 5 %: one request in twenty fails, far more than the 0.1 to
 *   1 % error budget a service usually has, and more than the few 502/503 a
 *   rolling update causes.
 * - critical above 25 %: one in four fails, which people notice; typically a
 *   backend down behind the route, or one of few replicas broken.
 */
const ERROR_WINDOW = '15m';
const MIN_REQUESTS = 200;
const MIN_ERRORS = 10;
const ERROR_WARNING = 0.05;
const ERROR_CRITICAL = 0.25;

export interface RouteTraffic {
  route: string;
  requests: number;
  errors: number;
}

/** What the agent found out about a failing route, beyond its counts. All optional: Prometheus may not have it. */
export interface RouteEvidence {
  /** 5xx per status code over the window. */
  codes?: Map<string, Record<string, number>>;
  /** 5xx share over the last 5 minutes: is it still going on? */
  recent?: Map<string, number>;
  /** 95th percentile of the answer time in seconds over the window. */
  p95?: Map<string, number>;
  /** The agent's inventory, to find the Service and pods behind a route. */
  inv?: Inventory;
  now?: Date;
}

const WINDOW_MS = 15 * 60_000;

/** The meaning of the most frequent 5xx code, as the first sentence of the cause. */
function codeMeaning(code: string | undefined): Text {
  switch (code) {
    case '500':
      return t('ingress.code.500');
    case '502':
      return t('ingress.code.502');
    case '503':
      return t('ingress.code.503');
    case '504':
      return t('ingress.code.504');
    default:
      return t('ingress.code.other');
  }
}

const pct = (share: number): Text => t('ingress.fact.percent', { n: Math.round(share * 1000) / 10 });

function seconds(s: number): Text {
  return s < 1
    ? t('ingress.fact.ms', { n: Math.round(s * 1000) })
    : t('ingress.fact.seconds', { n: Math.round(s * 10) / 10 });
}

/**
 * One issue per route above the thresholds, worst first. `module` is the
 * integration id. With `evidence`, the issue also says which codes, whether
 * it is still going on, how slow the route is, and what state its backend is
 * in, and names the backend's pods for their logs.
 */
export function evaluateErrorRates(module: string, routes: RouteTraffic[], evidence: RouteEvidence = {}): Issue[] {
  const now = evidence.now ?? new Date();
  return routes
    .filter((r) => r.requests >= MIN_REQUESTS && r.errors >= MIN_ERRORS && r.errors / r.requests > ERROR_WARNING)
    .sort((a, b) => b.errors / b.requests - a.errors / a.requests)
    .map((r) => {
      const share = r.errors / r.requests;
      const facts: IssueFact[] = [];
      const codes = Object.entries(evidence.codes?.get(r.route) ?? {})
        .filter(([, n]) => n >= 0.5)
        .sort((a, b) => b[1] - a[1]);
      if (codes.length > 0) {
        facts.push({
          label: t('ingress.fact.codes'),
          value: codes.map(([code, n]) => `${code} × ${Math.round(n)}`).join(', '),
        });
      }
      const recent = evidence.recent?.get(r.route);
      if (recent !== undefined) {
        facts.push({
          label: t('ingress.fact.recent'),
          value: pct(recent),
          tone: recent > ERROR_CRITICAL ? 'critical' : recent > ERROR_WARNING ? 'warning' : 'ok',
        });
      }
      const p95 = evidence.p95?.get(r.route);
      if (p95 !== undefined && Number.isFinite(p95)) {
        facts.push({ label: t('ingress.fact.p95'), value: seconds(p95), tone: p95 > 5 ? 'warning' : undefined });
      }
      const backend = evidence.inv ? backendOf(module, r.route, evidence.inv) : null;
      const parts: Text[] = [
        t('ingress.errors.counts', { errors: Math.round(r.errors), requests: Math.round(r.requests) }),
        codeMeaning(codes[0]?.[0]),
      ];
      if (backend) {
        const health = backendHealth(backend, now, WINDOW_MS);
        const name = backend.workload
          ? `${backend.workload.kind} ${backend.workload.name}`
          : `Service ${backend.service}`;
        facts.push({
          label: t('ingress.fact.backend'),
          value: t('ingress.fact.backendValue', { name, ready: health.ready, total: health.total }),
          tone: health.total === 0 || health.ready === 0 ? 'critical' : health.ready < health.total ? 'warning' : 'ok',
        });
        if (health.restarts > 0) {
          facts.push({
            label: t('ingress.fact.restarts'),
            value: `${health.restarts} (${health.reasons.join(', ')})`,
            tone: 'warning',
          });
        }
        parts.push(
          health.total === 0
            ? t('ingress.backend.none', { service: backend.service })
            : health.restarts > 0
              ? t('ingress.backend.restarting', { n: health.restarts, reason: health.reasons[0] ?? '' })
              : health.ready < health.total
                ? t('ingress.backend.notReady', { ready: health.ready, total: health.total })
                : t('ingress.backend.healthy'),
        );
      }
      return {
        id: `${module}/errors/${r.route}`,
        check: module,
        severity: share > ERROR_CRITICAL ? 'critical' : 'warning',
        title: t('ingress.errors.title', { route: r.route, pct: Math.round(share * 100) }),
        cause: t('common.sentences', { parts }),
        actions: [],
        ...(facts.length > 0 ? { facts } : {}),
        ...(backend && backend.pods.length > 0
          ? {
              logs: {
                namespace: backend.namespace,
                ...(backend.workload ? { workload: backend.workload } : {}),
                pods: backend.pods.slice(0, 10).map((p) => p.metadata.name),
                from: new Date(now.getTime() - WINDOW_MS).toISOString(),
              },
            }
          : {}),
      };
    });
}

/**
 * The evidence for the failing routes only: codes, the last 5 minutes and
 * the p95, three queries, none when nothing fails. `bucket` is the
 * controller's duration histogram (absent: no p95).
 */
export async function routeEvidence(
  prom: Prometheus,
  metric: string,
  by: string[],
  codeLabel: string,
  filter: string,
  bucket?: string,
): Promise<Pick<RouteEvidence, 'codes' | 'recent' | 'p95'>> {
  const group = by.join(', ');
  const sel = (extra: string) => `{${[filter, extra].filter(Boolean).join(',')}}`;
  const key = (m: Record<string, string>) =>
    by
      .map((l) => m[l] ?? '')
      .filter(Boolean)
      .join('/');
  const [codes, total5, failed5, p95] = await Promise.all([
    prom
      .query(`sum by (${group}, ${codeLabel}) (increase(${metric}${sel(`${codeLabel}=~"5.."`)}[${ERROR_WINDOW}]))`)
      .catch(() => []),
    prom.query(`sum by (${group}) (increase(${metric}${sel('')}[5m]))`).catch(() => []),
    prom.query(`sum by (${group}) (increase(${metric}${sel(`${codeLabel}=~"5.."`)}[5m]))`).catch(() => []),
    bucket
      ? prom
          .query(`histogram_quantile(0.95, sum by (${group}, le) (rate(${bucket}${sel('')}[${ERROR_WINDOW}])))`)
          .catch(() => [])
      : Promise.resolve([]),
  ]);
  const byCode = new Map<string, Record<string, number>>();
  for (const s of codes) {
    const k = key(s.metric);
    const code = s.metric[codeLabel];
    if (k && code) {
      byCode.set(k, { ...(byCode.get(k) ?? {}), [code]: s.value });
    }
  }
  const failed = new Map(failed5.map((s) => [key(s.metric), s.value]));
  const recent = new Map(
    total5.filter((s) => s.value >= 20).map((s) => [key(s.metric), (failed.get(key(s.metric)) ?? 0) / s.value]),
  );
  return { codes: byCode, recent, p95: new Map(p95.map((s) => [key(s.metric), s.value])) };
}

/** The routes `evaluateErrorRates` reported, with their severity, for the sheet's route list. */
export function failingRoutes(module: string, issues: Issue[]): Map<string, 'critical' | 'warning'> {
  const prefix = `${module}/errors/`;
  return new Map(
    issues
      .filter((i) => i.id.startsWith(prefix) && i.severity !== 'info')
      .map((i) => [i.id.slice(prefix.length), i.severity as 'critical' | 'warning']),
  );
}

/** Requests and 5xx per route from two `sum by (label) (increase(...))` queries. */
export async function routeTraffic(
  prom: Prometheus,
  metric: string,
  by: string[],
  codeLabel: string,
  filter = '',
): Promise<RouteTraffic[]> {
  const group = by.join(', ');
  const sel = (extra: string) => `{${[filter, extra].filter(Boolean).join(',')}}`;
  const [total, failed] = await Promise.all([
    prom.query(`sum by (${group}) (increase(${metric}${sel('')}[${ERROR_WINDOW}]))`),
    prom.query(`sum by (${group}) (increase(${metric}${sel(`${codeLabel}=~"5.."`)}[${ERROR_WINDOW}]))`),
  ]);
  const key = (m: Record<string, string>) =>
    by
      .map((l) => m[l] ?? '')
      .filter(Boolean)
      .join('/');
  const errors = new Map(failed.map((s) => [key(s.metric), s.value]));
  return total
    .filter((s) => key(s.metric) !== '')
    .map((s) => ({ route: key(s.metric), requests: s.value, errors: errors.get(key(s.metric)) ?? 0 }));
}

export function trafficStats(routes: RouteTraffic[], issues: Issue[]): Stat[] {
  const active = routes.filter((r) => r.requests >= MIN_REQUESTS);
  return [
    { label: t('ingress.stat.routes'), value: String(routes.length) },
    { label: t('ingress.stat.busy'), value: String(active.length), tone: 'muted' },
    {
      label: t('ingress.stat.failing'),
      value: String(issues.length),
      tone: issues.some((i) => i.severity === 'critical') ? 'critical' : issues.length ? 'warning' : 'ok',
    },
  ];
}

export function noPrometheus(): { issues: Issue[]; stats: Stat[] } {
  return {
    issues: [],
    stats: [{ label: t('ingress.stat.errorRates'), value: t('ingress.noPrometheus'), tone: 'muted' }],
  };
}
