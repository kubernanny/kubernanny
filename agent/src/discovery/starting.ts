import { podOwner, podReady } from '../checks/pods.check';
import type { Inventory } from '../inventory/inventory';
import { allWorkloads, readiness } from './discovery';

/** How long a new pod may take to become ready (or an old one to go) before its workload counts as not ready. */
const START_GRACE_MS = 5 * 60_000;

const cache = new WeakMap<Inventory, Set<string>>();

/**
 * The workloads (`<ns>/<kind>/<name>`) that are short of ready pods only
 * because those pods were just created or are being replaced: a rollout, a
 * restart, a scale-up, a pod moving to another node. Without this every
 * restart of a single replica turned the light red for a moment. A pod that
 * crashes or cannot pull its image is reported on its own, at once.
 */
export function startingWorkloads(inv: Inventory): Set<string> {
  const known = cache.get(inv);
  if (known) {
    return known;
  }
  const inMotion = new Map<string, number>();
  for (const pod of inv.pods) {
    if (podReady(pod) && !pod.metadata.deletionTimestamp) {
      continue;
    }
    const since = Date.parse(pod.metadata.deletionTimestamp ?? pod.metadata.creationTimestamp ?? '');
    // `deletionTimestamp` is the end of the grace period, so it may lie ahead.
    if (inv.at.getTime() - since < START_GRACE_MS) {
      const owner = podOwner(pod);
      const key = `${pod.metadata.namespace ?? 'default'}/${owner.kind}/${owner.name}`;
      inMotion.set(key, (inMotion.get(key) ?? 0) + 1);
    }
  }
  const out = new Set<string>();
  for (const { kind, w } of allWorkloads(inv)) {
    const { ready, desired } = readiness(kind, w);
    const key = `${w.metadata.namespace ?? 'default'}/${kind}/${w.metadata.name}`;
    if (ready < desired && (inMotion.get(key) ?? 0) >= desired - ready) {
      out.add(key);
    }
  }
  cache.set(inv, out);
  return out;
}
