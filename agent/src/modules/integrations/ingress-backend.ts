import { podOwner, podReady } from '../../checks/pods.check';
import type { FullPod, Inventory, Service } from '../../inventory/inventory';

/**
 * What stands behind an ingress route: the Service and its pods, taken from
 * the agent's own inventory. The route's name comes from Prometheus, which
 * can be forged by anything in the cluster, so it only selects among real
 * Services and Ingresses; it never names a pod by itself.
 */
export interface Backend {
  namespace: string;
  service: string;
  workload?: { kind: string; name: string };
  pods: FullPod[];
}

interface ContainerStatusFull {
  name: string;
  ready?: boolean;
  restartCount?: number;
  lastState?: { terminated?: { reason?: string; finishedAt?: string } };
}

function servicePods(inv: Inventory, svc: Service): FullPod[] {
  const sel = svc.spec?.selector;
  if (!sel || Object.keys(sel).length === 0) {
    return [];
  }
  return inv.pods.filter(
    (p) =>
      p.metadata.namespace === svc.metadata.namespace &&
      !p.metadata.deletionTimestamp &&
      p.status?.phase !== 'Succeeded' &&
      p.status?.phase !== 'Failed' &&
      Object.entries(sel).every(([k, v]) => p.metadata.labels?.[k] === v),
  );
}

function backend(inv: Inventory, namespace: string, name: string | undefined): Backend | null {
  const svc = name
    ? inv.services.find((s) => s.metadata.namespace === namespace && s.metadata.name === name)
    : undefined;
  if (!svc) {
    return null;
  }
  const pods = servicePods(inv, svc);
  const owner = pods[0] ? podOwner(pods[0]) : undefined;
  return {
    namespace,
    service: svc.metadata.name,
    ...(owner && owner.kind !== 'Pod' ? { workload: { kind: owner.kind, name: owner.name } } : {}),
    pods,
  };
}

/**
 * Traefik names a Kubernetes service `<ns>-<service>-<port>@kubernetes`, an
 * Ingress router `<ns>-<ingress>-<host…>@kubernetes` and an IngressRoute
 * `<ns>-<name>-<hash>@kubernetescrd`. ingress-nginx's routes are
 * `<namespace>/<ingress>`. The longest matching name wins, so `shop-web` is
 * not taken for `shop-web-api`.
 */
export function backendOf(module: string, route: string, inv: Inventory): Backend | null {
  if (module === 'ingress-nginx') {
    const [ns, name] = route.split('/');
    const ing = inv.ingresses.find((i) => i.metadata.namespace === ns && i.metadata.name === name);
    const svc = ing?.spec?.rules?.flatMap((r) => r.http?.paths ?? []).find((p) => p.backend?.service)?.backend?.service;
    return ns && svc ? backend(inv, ns, svc.name) : null;
  }
  const at = route.lastIndexOf('@');
  const provider = at >= 0 ? route.slice(at + 1) : '';
  const bare = at >= 0 ? route.slice(0, at) : route;
  if (provider === 'kubernetes') {
    // A service metric: exactly <ns>-<service>-<port number or name>.
    for (const s of inv.services) {
      for (const p of s.spec?.ports ?? []) {
        for (const port of [String(p.port), p.name].filter(Boolean)) {
          if (bare === `${s.metadata.namespace}-${s.metadata.name}-${port}`) {
            return backend(inv, s.metadata.namespace ?? 'default', s.metadata.name);
          }
        }
      }
    }
    // A router of an Ingress: <ns>-<ingress>-…
    const ing = [...inv.ingresses]
      .filter((i) => bare.startsWith(`${i.metadata.namespace}-${i.metadata.name}-`))
      .sort((a, b) => b.metadata.name.length - a.metadata.name.length)[0];
    const svc = ing?.spec?.rules?.flatMap((r) => r.http?.paths ?? []).find((p) => p.backend?.service)?.backend?.service;
    return ing && svc ? backend(inv, ing.metadata.namespace ?? 'default', svc.name) : null;
  }
  if (provider === 'kubernetescrd') {
    const ir = [...inv.ingressRoutes]
      .filter((i) => bare.startsWith(`${i.metadata.namespace}-${i.metadata.name}-`))
      .sort((a, b) => b.metadata.name.length - a.metadata.name.length)[0];
    const svc = ir?.spec?.routes?.flatMap((r) => r.services ?? []).find((s) => !s.kind || s.kind === 'Service');
    return ir && svc ? backend(inv, svc.namespace ?? ir.metadata.namespace ?? 'default', svc.name) : null;
  }
  return null;
}

export interface BackendHealth {
  ready: number;
  total: number;
  /** Container restarts whose previous run ended within the window. */
  restarts: number;
  /** Reasons those runs ended with, most frequent first (OOMKilled, Error, …). */
  reasons: string[];
}

export function backendHealth(b: Backend, now: Date, windowMs: number): BackendHealth {
  let restarts = 0;
  const reasons = new Map<string, number>();
  for (const p of b.pods) {
    for (const c of (p.status?.containerStatuses ?? []) as ContainerStatusFull[]) {
      const term = c.lastState?.terminated;
      const at = Date.parse(term?.finishedAt ?? '');
      if (Number.isFinite(at) && now.getTime() - at <= windowMs) {
        restarts++;
        const reason = term?.reason ?? 'Unknown';
        reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      }
    }
  }
  return {
    ready: b.pods.filter(podReady).length,
    total: b.pods.length,
    restarts,
    reasons: [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([r]) => r),
  };
}
