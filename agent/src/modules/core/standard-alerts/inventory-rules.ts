/**
 * The upstream alerts Kubernanny can judge from the objects it already reads,
 * without Prometheus: they run in every cluster.
 */
import { Issue } from '../../../checks/types';
import { t } from '../../../i18n/text';
import { Inventory, parseQuantity } from '../../../inventory/inventory';
import type { AlertMatch } from './alertmanager-dedupe';

const ID = 'standard-alerts';

/** Requests against what the cluster can still offer after losing the node that hurts most. */
export interface Overcommit {
  resource: 'cpu' | 'memory';
  /** Requests that must find room on the other nodes when `node` is gone (cores, bytes). */
  requested: number;
  /** What the other nodes offer: the sum of their allocatable. */
  remaining: number;
  /** The node whose loss leaves the least headroom. */
  node: string;
  nodes: number;
}

/** Pods that hold their requests: everything not finished (kube-state-metrics' Pending|Running, as the mixin's recording rule counts). */
const holdsResources = (phase: string | undefined) => phase !== 'Succeeded' && phase !== 'Failed';

/**
 * Pods that belong to their node and go away with it instead of moving: DaemonSet pods,
 * static pods (their mirror pod is owned by the Node) and Longhorn's instance managers,
 * one per node. Counting them as if they moved makes every cluster look overcommitted:
 * each node's apiserver, etcd and CNI would seem to need room twice.
 */
const BOUND_TO_NODE: Readonly<Record<string, (apiVersion: string) => boolean>> = {
  DaemonSet: (v) => v.startsWith('apps/'),
  Node: (v) => v === 'v1',
  InstanceManager: (v) => v.startsWith('longhorn.io/'),
};

type Pod = Inventory['pods'][number];

export function boundToNode(p: Pod): boolean {
  return (p.metadata.ownerReferences ?? []).some(
    (r) => Object.hasOwn(BOUND_TO_NODE, r.kind) && BOUND_TO_NODE[r.kind](r.apiVersion ?? ''),
  );
}

const requests = (p: Pod, resource: 'cpu' | 'memory') =>
  (p.spec?.containers ?? []).reduce((sum, c) => sum + parseQuantity(c.resources?.requests?.[resource]), 0);

/**
 * For each node in turn: what the pods would request of the others if it failed. The pods
 * bound to the failed node leave with it; everything else, Pending pods included, needs
 * room on the rest. Reported for the node whose loss is worst, which need not be the largest.
 */
export function overcommit(inv: Inventory): Overcommit[] {
  return (['cpu', 'memory'] as const).map((resource) => {
    const capacity = new Map(inv.nodes.map((n) => [n.metadata.name, parseQuantity(n.status?.allocatable?.[resource])]));
    const total = [...capacity.values()].reduce((a, b) => a + b, 0);
    let requested = 0;
    const bound = new Map<string, number>();
    for (const p of inv.pods) {
      if (!holdsResources(p.status?.phase)) {
        continue;
      }
      const r = requests(p, resource);
      requested += r;
      const node = p.spec?.nodeName;
      if (node && boundToNode(p)) {
        bound.set(node, (bound.get(node) ?? 0) + r);
      }
    }
    let worst: Overcommit = { resource, requested, remaining: total, node: '', nodes: capacity.size };
    for (const [node, own] of capacity) {
      const candidate = { ...worst, node, requested: requested - (bound.get(node) ?? 0), remaining: total - own };
      if (!worst.node || headroom(candidate) < headroom(worst)) {
        worst = candidate;
      }
    }
    return worst;
  });
}

/** What is left over on the other nodes; with nothing left at all, the worst there is. */
const headroom = (o: Overcommit) => (o.remaining > 0 ? o.remaining - o.requested : -Infinity);

/** Requests as a share of what the other nodes offer, in percent; undefined when there is nothing to fail over to. */
export function failoverShare(o: Overcommit): number | undefined {
  return o.nodes > 1 && o.remaining > 0 ? Math.round((o.requested / o.remaining) * 100) : undefined;
}

/**
 * KubeCPUOvercommit / KubeMemoryOvercommit (kubernetes-mixin, warning, for 10m):
 *   sum(requests) - (sum(allocatable) - max(allocatable)) > 0 and (sum(allocatable) - max(allocatable)) > 0
 * The cluster cannot lose a node: the pods running there would not fit on the others.
 * Stricter about what has to move than upstream: pods bound to the failed node (DaemonSets,
 * static pods, Longhorn instance managers) leave with it, and every node is tried, not only the largest.
 * Requests only change with deployments, so the instantaneous value stands in for the `for`.
 */
export function evaluateOvercommit(values: Overcommit[]): { issues: Issue[]; matches: AlertMatch[] } {
  const issues: Issue[] = [];
  const matches: AlertMatch[] = [];
  for (const o of values) {
    const pct = failoverShare(o);
    if (pct === undefined || o.requested <= o.remaining) {
      continue;
    }
    const id = `${ID}/overcommit/${o.resource}`;
    issues.push({
      id,
      check: ID,
      severity: 'warning',
      title: t(o.resource === 'cpu' ? 'std.overcommit.cpuTitle' : 'std.overcommit.memoryTitle', { pct, node: o.node }),
      cause: t('std.overcommit.cause', { pct, node: o.node }),
      actions: [],
    });
    matches.push({
      issueId: id,
      alerts: [o.resource === 'cpu' ? 'KubeCPUOvercommit' : 'KubeMemoryOvercommit'],
      labels: {},
    });
  }
  return { issues, matches };
}

/** KubeletTooManyPods (kubernetes-mixin, info): running pods / the node's pod capacity > 95 %. A hint, as upstream. */
export function evaluatePodCapacity(inv: Inventory): { issues: Issue[]; matches: AlertMatch[] } {
  const issues: Issue[] = [];
  const matches: AlertMatch[] = [];
  for (const n of inv.nodes) {
    const capacity = parseQuantity(n.status?.capacity?.pods);
    if (capacity <= 1) {
      continue;
    }
    const running = inv.pods.filter(
      (p) => p.spec?.nodeName === n.metadata.name && holdsResources(p.status?.phase),
    ).length;
    if (running / capacity > 0.95) {
      const id = `${ID}/too-many-pods/${n.metadata.name}`;
      issues.push({
        id,
        check: ID,
        severity: 'info',
        title: t('std.tooManyPods.title', { node: n.metadata.name, n: running, max: capacity }),
        cause: t('std.tooManyPods.cause'),
        actions: [],
      });
      matches.push({ issueId: id, alerts: ['KubeletTooManyPods'], labels: { node: n.metadata.name } });
    }
  }
  return { issues, matches };
}

/** "v1.36.6+rke2r1" -> "1.36". */
const minor = (v: string | undefined) => /^v?(\d+\.\d+)/.exec(v ?? '')?.[1];

/**
 * KubeVersionMismatch (kubernetes-mixin, warning for 15m): more than one minor version among the components.
 * A hint here: every rolling upgrade passes through it, and it only matters when it stays.
 */
export function evaluateVersions(inv: Inventory): { issues: Issue[]; matches: AlertMatch[] } {
  const versions = new Set(
    [minor(inv.version?.gitVersion), ...inv.nodes.map((n) => minor(n.status?.nodeInfo?.kubeletVersion))].filter(
      (v): v is string => !!v,
    ),
  );
  if (versions.size <= 1) {
    return { issues: [], matches: [] };
  }
  const id = `${ID}/version-mismatch`;
  const list = [...versions].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return {
    issues: [
      {
        id,
        check: ID,
        severity: 'info',
        title: t('std.versionMismatch.title', { versions: list.join(', ') }),
        cause: t('std.versionMismatch.cause'),
        actions: [],
      },
    ],
    matches: [{ issueId: id, alerts: ['KubeVersionMismatch'], labels: {} }],
  };
}
