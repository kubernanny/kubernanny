import { t } from '../i18n/text';
import type { FullPod, Inventory } from '../inventory/inventory';
import { ageText, condition, Issue } from './types';

const MIN = 60_000;

/** The leases the two controllers renew every few seconds in kube-system. */
export const CONTROL_PLANE_LEASES = ['kube-scheduler', 'kube-controller-manager'] as const;
export type ControlPlaneLease = (typeof CONTROL_PLANE_LEASES)[number];

const LEASE_STALE_MS = 5 * MIN;
/** A lease that was already this old when the agent first saw it is a leftover (leader election switched off since). */
const LEFTOVER_MS = 24 * 60 * MIN;
/** Clocks of the control plane and the API server differ a little. */
const SKEW_MS = MIN;

/** Whether pods show the component at work after `since`: placed by the scheduler, created by a controller. */
function atWork(name: ControlPlaneLease, pods: FullPod[], since: number): boolean {
  return pods.some((p) => {
    const owner = p.metadata.ownerReferences?.[0]?.kind;
    if (owner === 'Node') {
      return false; // a static pod: the kubelet made and placed it
    }
    if (name === 'kube-scheduler') {
      const scheduled = condition(p.status?.conditions, 'PodScheduled');
      return scheduled?.status === 'True' && Date.parse(scheduled.lastTransitionTime ?? '') > since + SKEW_MS;
    }
    return (
      ['ReplicaSet', 'StatefulSet', 'DaemonSet', 'Job'].includes(owner ?? '') &&
      Date.parse(p.metadata.creationTimestamp ?? '') > since + SKEW_MS
    );
  });
}

/**
 * The scheduler and the controller manager, by the lease each renews. When one
 * stops, nothing breaks at first: running pods run on. But nothing new
 * starts, nothing is replaced, a node that fails is not even noticed, and no
 * other check can see it, because all of them read what these two write.
 * `seenFresh`: leases the agent has seen renewed since it started.
 */
export function evaluateControlPlane(
  inv: Inventory,
  renewed: ReadonlyMap<ControlPlaneLease, number>,
  seenFresh: ReadonlySet<ControlPlaneLease>,
): Issue[] {
  const issues: Issue[] = [];
  for (const [name, at] of renewed) {
    const age = inv.at.getTime() - at;
    if (age < LEASE_STALE_MS || (age > LEFTOVER_MS && !seenFresh.has(name)) || atWork(name, inv.pods, at)) {
      continue;
    }
    issues.push({
      id: `apiserver/${name}`,
      check: 'nodes',
      severity: 'critical',
      title: t('controlPlane.stopped.title', { name, age: ageText(age) }),
      cause: t(name === 'kube-scheduler' ? 'controlPlane.scheduler.cause' : 'controlPlane.controllerManager.cause'),
      actions: [],
    });
  }
  return issues;
}

export interface StaleApi {
  group: string;
  version: string;
}

/** An aggregated API is away for a moment whenever its pod restarts. */
const API_GRACE_MS = 5 * MIN;

/**
 * APIs other components serve through the API server (metrics, custom metrics,
 * …) whose backend does not answer. metrics.k8s.io is the metrics-server
 * module's. `firstSeen` keeps since when; the caller holds it between runs.
 */
export function evaluateStaleApis(stale: StaleApi[], firstSeen: Map<string, number>, now: Date): Issue[] {
  const names = new Set(stale.filter((a) => a.group !== 'metrics.k8s.io').map((a) => `${a.version}.${a.group}`));
  for (const name of firstSeen.keys()) {
    if (!names.has(name)) {
      firstSeen.delete(name);
    }
  }
  const issues: Issue[] = [];
  for (const name of [...names].sort()) {
    const since = firstSeen.get(name) ?? now.getTime();
    firstSeen.set(name, since);
    if (now.getTime() - since >= API_GRACE_MS) {
      issues.push({
        id: `apiserver/api/${name}`,
        check: 'nodes',
        severity: 'warning',
        title: t('apiserver.api.title', { api: name }),
        cause: t('apiserver.api.cause', { api: name }),
        actions: [],
      });
    }
  }
  return issues;
}

/** Deleting a namespace takes a minute or two, longer with volumes to detach. */
const NAMESPACE_GRACE_MS = 15 * MIN;

/** Namespaces that hang in Terminating, with what Kubernetes still waits for. */
export function evaluateTerminatingNamespaces(inv: Inventory): Issue[] {
  return (inv.terminatingNamespaces ?? [])
    .filter((ns) => inv.at.getTime() - ns.since >= NAMESPACE_GRACE_MS)
    .map((ns) => ({
      id: `namespaces/${ns.name}/terminating`,
      check: 'nodes',
      severity: 'warning' as const,
      title: t('namespaces.terminating.title', { namespace: ns.name, age: ageText(inv.at.getTime() - ns.since) }),
      cause: t('namespaces.terminating.cause', { message: ns.waitsFor }),
      actions: [],
    }));
}

/** The one line of a namespace's deletion conditions that names what is left. */
export function namespaceWaitsFor(
  conditions: { type: string; status: string; message?: string }[] | undefined,
): string | undefined {
  const order = [
    'NamespaceFinalizersRemaining',
    'NamespaceDeletionDiscoveryFailure',
    'NamespaceDeletionContentFailure',
    'NamespaceContentRemaining',
  ];
  for (const type of order) {
    const c = condition(conditions, type);
    if (c?.status === 'True' && c.message) {
      return c.message.replace(/\.?$/, '.');
    }
  }
  return undefined;
}
