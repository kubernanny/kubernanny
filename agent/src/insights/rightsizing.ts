import { allWorkloads, readiness } from '../discovery/discovery';
import { t, Text } from '../i18n/text';
import { Inventory, parseQuantity } from '../inventory/inventory';
import type { Prometheus, PromSample } from '../modules/service-proxy';

/**
 * Requests and limits against seven days of real use, per workload, with a
 * Helm snippet to paste. Needs Prometheus with cAdvisor's container metrics
 * (kube-prometheus-stack has them). Suggestions only: Kubernanny changes
 * nothing, and raises no issue.
 */
export interface RightsizingRow {
  namespace: string;
  kind: string;
  name: string;
  /** Highest memory of one pod in seven days (working set, its containers summed). */
  memPeak: number;
  /** 95th percentile of one pod's CPU in seven days, millicores. */
  cpuP95Milli: number;
  /** Per pod, summed over its containers, from the workload's template. */
  memRequest: number;
  memLimit: number | null;
  cpuRequestMilli: number;
  suggestions: Suggestion[];
  /** `resources:` for the values of a single-container workload; null with several containers. */
  helm: string | null;
}

export interface Suggestion {
  what: 'memRequest' | 'memLimit' | 'cpuRequest';
  from: string;
  to: string;
  why: Text;
}

export interface Rightsizing {
  available: boolean;
  rows: RightsizingRow[];
}

const MI = 1024 * 1024;

function cpuMilli(q: string | undefined): number {
  return !q ? 0 : q.endsWith('m') ? Number(q.slice(0, -1)) : Number(q) * 1000;
}

/** Up to the next 16 Mi (memory) or 10 m (CPU), so suggestions read as round numbers. */
export function memQuantity(bytes: number): string {
  const mi = Math.max(16, Math.ceil(bytes / MI / 16) * 16);
  return mi >= 1024 && mi % 1024 === 0 ? `${mi / 1024}Gi` : `${mi}Mi`;
}

export function cpuQuantity(milli: number): string {
  const m = Math.max(10, Math.ceil(milli / 10) * 10);
  return m % 1000 === 0 ? String(m / 1000) : `${m}m`;
}

/**
 * The suggestions for one workload:
 * - memory request far above the peak (less than half used, over 64 Mi to
 *   gain): lower it to the peak plus 20 %; no request: set one;
 * - memory limit within 10 % of the peak: raise it to the peak plus 30 %,
 *   the next spike is an OOMKill;
 * - CPU request over three times the p95 (and 50 m to gain): lower it to the
 *   p95 plus 20 %; no request: set one.
 */
export function suggest(row: Omit<RightsizingRow, 'suggestions' | 'helm'>): Suggestion[] {
  const out: Suggestion[] = [];
  const memTarget = row.memPeak * 1.2;
  if (row.memRequest === 0 && row.memPeak > 0) {
    out.push({ what: 'memRequest', from: '–', to: memQuantity(memTarget), why: t('rightsizing.memNone') });
  } else if (row.memPeak < row.memRequest * 0.5 && row.memRequest - memTarget > 64 * MI) {
    out.push({
      what: 'memRequest',
      from: memQuantity(row.memRequest),
      to: memQuantity(memTarget),
      why: t('rightsizing.memHigh', { pct: Math.round((row.memPeak / row.memRequest) * 100) }),
    });
  }
  if (row.memLimit !== null && row.memPeak > row.memLimit * 0.9) {
    out.push({
      what: 'memLimit',
      from: memQuantity(row.memLimit),
      to: memQuantity(row.memPeak * 1.3),
      why: t('rightsizing.memLimit', { pct: Math.round((row.memPeak / row.memLimit) * 100) }),
    });
  }
  const cpuTarget = row.cpuP95Milli * 1.2;
  if (row.cpuRequestMilli === 0 && row.cpuP95Milli > 0) {
    out.push({ what: 'cpuRequest', from: '–', to: cpuQuantity(cpuTarget), why: t('rightsizing.cpuNone') });
  } else if (row.cpuRequestMilli > row.cpuP95Milli * 3 && row.cpuRequestMilli - cpuTarget > 50) {
    out.push({
      what: 'cpuRequest',
      from: cpuQuantity(row.cpuRequestMilli),
      to: cpuQuantity(cpuTarget),
      why: t('rightsizing.cpuHigh', { p95: cpuQuantity(row.cpuP95Milli) }),
    });
  }
  return out;
}

/** The `resources:` block with the suggestions applied, keeping what they do not touch. */
export function helmSnippet(row: Omit<RightsizingRow, 'helm'>): string {
  const get = (w: Suggestion['what']) => row.suggestions.find((s) => s.what === w)?.to;
  const memReq = get('memRequest') ?? (row.memRequest ? memQuantity(row.memRequest) : undefined);
  const cpuReq = get('cpuRequest') ?? (row.cpuRequestMilli ? cpuQuantity(row.cpuRequestMilli) : undefined);
  const memLim = get('memLimit') ?? (row.memLimit !== null ? memQuantity(row.memLimit) : undefined);
  const lines = ['resources:', '  requests:'];
  if (cpuReq) {
    lines.push(`    cpu: ${cpuReq}`);
  }
  if (memReq) {
    lines.push(`    memory: ${memReq}`);
  }
  if (memLim) {
    lines.push('  limits:', `    memory: ${memLim}`);
  }
  return lines.join('\n');
}

/** The workload a pod of the last week belonged to: the longest workload name in its namespace it starts with. */
function ownerByName(
  byNs: Map<string, { kind: string; name: string }[]>,
  ns: string,
  pod: string,
): { kind: string; name: string } | undefined {
  return (byNs.get(ns) ?? [])
    .filter((w) => pod.startsWith(`${w.name}-`))
    .sort((a, b) => b.name.length - a.name.length)[0];
}

export async function rightsizing(inv: Inventory, prom: Prometheus | null): Promise<Rightsizing> {
  if (!prom) {
    return { available: false, rows: [] };
  }
  const sel = 'container!="",container!="POD"';
  const [mem, cpu] = await Promise.all([
    prom.query(`sum by (namespace, pod) (max_over_time(container_memory_working_set_bytes{${sel}}[7d]))`),
    prom.query(
      `sum by (namespace, pod) (quantile_over_time(0.95, rate(container_cpu_usage_seconds_total{${sel}}[5m])[7d:15m]))`,
    ),
  ]);
  if (mem.length === 0 && cpu.length === 0) {
    return { available: false, rows: [] };
  }
  const workloads = allWorkloads(inv).filter(({ kind, w }) => readiness(kind, w).desired > 0);
  const byNs = new Map<string, { kind: string; name: string }[]>();
  for (const { kind, w } of workloads) {
    const ns = w.metadata.namespace ?? 'default';
    byNs.set(ns, [...(byNs.get(ns) ?? []), { kind, name: w.metadata.name }]);
  }
  const peak = (samples: PromSample[]) => {
    const out = new Map<string, number>();
    for (const s of samples) {
      const ns = s.metric.namespace ?? '';
      const owner = ownerByName(byNs, ns, s.metric.pod ?? '');
      if (owner && Number.isFinite(s.value)) {
        const key = `${ns}/${owner.kind}/${owner.name}`;
        out.set(key, Math.max(out.get(key) ?? 0, s.value));
      }
    }
    return out;
  };
  const memPeak = peak(mem);
  const cpuPeak = peak(cpu);
  const rows: RightsizingRow[] = [];
  for (const { kind, w } of workloads) {
    const ns = w.metadata.namespace ?? 'default';
    const key = `${ns}/${kind}/${w.metadata.name}`;
    if (!memPeak.has(key) && !cpuPeak.has(key)) {
      continue;
    }
    const containers = w.spec?.template?.spec?.containers ?? [];
    const limits = containers.map((c) => c.resources?.limits?.memory);
    const base = {
      namespace: ns,
      kind,
      name: w.metadata.name,
      memPeak: memPeak.get(key) ?? 0,
      cpuP95Milli: Math.round((cpuPeak.get(key) ?? 0) * 1000),
      memRequest: containers.reduce((s, c) => s + parseQuantity(c.resources?.requests?.memory), 0),
      memLimit: limits.every(Boolean) && limits.length > 0 ? limits.reduce((s, l) => s + parseQuantity(l), 0) : null,
      cpuRequestMilli: containers.reduce((s, c) => s + cpuMilli(c.resources?.requests?.cpu), 0),
    };
    const suggestions = suggest(base);
    const withSuggestions = { ...base, suggestions };
    rows.push({
      ...withSuggestions,
      helm: containers.length === 1 && suggestions.length > 0 ? helmSnippet(withSuggestions) : null,
    });
  }
  // Most to gain or most at risk first: a limit about to be hit, then the biggest memory over-reservation.
  return {
    available: true,
    rows: rows.sort(
      (a, b) =>
        Number(b.suggestions.some((s) => s.what === 'memLimit')) -
          Number(a.suggestions.some((s) => s.what === 'memLimit')) ||
        b.memRequest - b.memPeak - (a.memRequest - a.memPeak),
    ),
  };
}
