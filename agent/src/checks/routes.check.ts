import { t } from '../i18n/text';
import type { Inventory, Service } from '../inventory/inventory';
import { selects } from '../inventory/inventory';
import { ageText, Issue } from './types';

const MIN = 60_000;
/** A chart applies the Ingress and the Service in any order. */
const NEW_ROUTE_MS = 10 * MIN;

interface Target {
  /** The route, for the issue id and the title. */
  kind: 'Ingress' | 'HTTPRoute' | 'IngressRoute';
  namespace: string;
  name: string;
  host?: string;
  created?: string;
  service: string;
  serviceNamespace: string;
  port?: number | string;
}

/** cert-manager's solver Ingresses come and go with a challenge. */
const SOLVER = /^cm-acme-http-solver-/;

/** Every Service an Ingress, HTTPRoute or IngressRoute names. Other backends (TraefikService, …) are left out. */
export function routeTargets(inv: Inventory): Target[] {
  const out: Target[] = [];
  for (const i of inv.ingresses) {
    const namespace = i.metadata.namespace ?? 'default';
    if (SOLVER.test(i.metadata.name)) {
      continue;
    }
    for (const r of i.spec?.rules ?? []) {
      for (const p of r.http?.paths ?? []) {
        const s = p.backend?.service;
        if (s?.name) {
          out.push({
            kind: 'Ingress',
            namespace,
            name: i.metadata.name,
            host: r.host,
            created: i.metadata.creationTimestamp,
            service: s.name,
            serviceNamespace: namespace,
            port: s.port?.number ?? s.port?.name,
          });
        }
      }
    }
  }
  for (const h of inv.httpRoutes) {
    const namespace = h.metadata.namespace ?? 'default';
    for (const b of (h.spec?.rules ?? []).flatMap((r) => r.backendRefs ?? [])) {
      if (!b.kind || b.kind === 'Service') {
        out.push({
          kind: 'HTTPRoute',
          namespace,
          name: h.metadata.name,
          host: h.spec?.hostnames?.[0],
          created: h.metadata.creationTimestamp,
          service: b.name,
          serviceNamespace: b.namespace ?? namespace,
          port: b.port,
        });
      }
    }
  }
  for (const r of inv.ingressRoutes) {
    const namespace = r.metadata.namespace ?? 'default';
    for (const s of (r.spec?.routes ?? []).flatMap((x) => x.services ?? [])) {
      // `api@internal` and the like are Traefik's own.
      if ((!s.kind || s.kind === 'Service') && !s.name.includes('@')) {
        out.push({
          kind: 'IngressRoute',
          namespace,
          name: r.metadata.name,
          created: r.metadata.creationTimestamp,
          service: s.name,
          serviceNamespace: s.namespace ?? namespace,
          port: s.port,
        });
      }
    }
  }
  return out;
}

/** Nothing the selector could ever match: no pod, and no workload whose pods would carry the labels (one scaled to 0 is on purpose). */
function selectsNothing(inv: Inventory, svc: Service): boolean {
  const matchLabels = svc.spec?.selector;
  if (!matchLabels || Object.keys(matchLabels).length === 0) {
    return false;
  }
  const ns = svc.metadata.namespace;
  const hit = (labels: Record<string, string> | undefined) => selects({ matchLabels }, labels);
  return (
    !inv.pods.some((p) => p.metadata.namespace === ns && hit(p.metadata.labels)) &&
    ![...inv.deployments, ...inv.statefulsets, ...inv.daemonsets].some(
      (w) => w.metadata.namespace === ns && hit(w.spec?.template?.metadata?.labels),
    )
  );
}

/** Routes whose address answers with an error whatever happens: the Service is not there, lacks the port, or finds no pod. */
export function evaluateRoutes(inv: Inventory): Issue[] {
  // Never read since the agent started: a Service missing from an empty list proves nothing. A later
  // failed read keeps the last list, and with it the issues that are open.
  if (
    (['services', 'deployments', 'statefulsets', 'daemonsets'] as const).some(
      (k) => inv.stale.includes(k) && inv[k].length === 0,
    )
  ) {
    return [];
  }
  const issues = new Map<string, Issue>();
  for (const r of routeTargets(inv)) {
    const age = inv.at.getTime() - Date.parse(r.created ?? '');
    if (age < NEW_ROUTE_MS) {
      continue;
    }
    const id = `routes/${r.namespace}/${r.kind}/${r.name}/${r.service}`;
    if (issues.has(id)) {
      continue;
    }
    const service = `${r.serviceNamespace}/${r.service}`;
    const svc = inv.services.find(
      (s) => s.metadata.name === r.service && (s.metadata.namespace ?? 'default') === r.serviceNamespace,
    );
    const ports = svc?.spec?.ports ?? [];
    const cause = !svc
      ? t('routes.noService', { service })
      : svc.spec?.type === 'ExternalName'
        ? null
        : r.port !== undefined && ports.length > 0 && !ports.some((p) => p.port === Number(r.port) || p.name === r.port)
          ? t('routes.noPort', { service, port: String(r.port), ports: ports.map((p) => String(p.port)).join(', ') })
          : selectsNothing(inv, svc)
            ? t('routes.noPods', {
                service,
                selector: Object.entries(svc.spec?.selector ?? {})
                  .map(([k, v]) => `${k}=${v}`)
                  .join(', '),
              })
            : null;
    if (cause) {
      issues.set(id, {
        id,
        check: 'nodes',
        severity: 'warning',
        title: t('routes.title', { route: r.host ?? `${r.namespace}/${r.name}` }),
        cause,
        actions: [],
      });
    }
  }
  return [...issues.values()];
}

/** A host with a certificate of its own, and where the agent reaches the ingress controller that serves it. */
export interface TlsHost {
  namespace: string;
  ingress: string;
  host: string;
  secret: string;
  address: string;
}

/**
 * The TLS hosts of the Ingresses and an in-cluster address for each: the
 * ClusterIP of the LoadBalancer Service whose address the Ingress carries,
 * else that address itself when it is one of the nodes (a controller on the
 * host's port). Anything else is left out: the agent opens no connection to an
 * address only an Ingress status names.
 */
export function tlsHosts(inv: Inventory): TlsHost[] {
  const nodeAddresses = new Set(inv.nodes.flatMap((n) => (n.status?.addresses ?? []).map((a) => a.address)));
  const out = new Map<string, TlsHost>();
  for (const i of inv.ingresses) {
    const at = (i.status?.loadBalancer?.ingress ?? []).map((x) => x.ip ?? x.hostname).filter((x) => x !== undefined);
    const svc = inv.services.find(
      (s) =>
        s.spec?.type === 'LoadBalancer' &&
        s.spec.ports?.some((p) => p.port === 443) &&
        (s.status?.loadBalancer?.ingress ?? []).some((x) => at.includes((x.ip ?? x.hostname)!)),
    );
    const clusterIp = svc?.spec?.clusterIP;
    const address = clusterIp && clusterIp !== 'None' ? clusterIp : at.find((a) => nodeAddresses.has(a));
    if (!address) {
      continue;
    }
    for (const tls of i.spec?.tls ?? []) {
      for (const host of tls.hosts ?? []) {
        if (tls.secretName && !out.has(host)) {
          out.set(host, {
            namespace: i.metadata.namespace ?? 'default',
            ingress: i.metadata.name,
            host,
            secret: tls.secretName,
            address,
          });
        }
      }
    }
  }
  return [...out.values()];
}

export interface Served {
  notBefore: number;
  notAfter: number;
}

/**
 * Certificates the ingress controller serves that ran out or soon will. The
 * date is the one visitors get, so it also covers certificates nobody watches
 * (copied into a Secret by hand, renewed by the controller itself). Short-lived
 * ones are close to their end all the time: they count only in their last 15 %.
 */
export function evaluateServedCertificates(
  served: { host: TlsHost; cert: Served }[],
  now: Date,
  opts: { warnDays: number; criticalDays: number },
): Issue[] {
  const DAY = 24 * 60 * MIN;
  return served.flatMap(({ host: h, cert }): Issue[] => {
    const left = cert.notAfter - now.getTime();
    const limit = Math.min(opts.warnDays * DAY, 0.15 * (cert.notAfter - cert.notBefore));
    if (left > limit) {
      return [];
    }
    const secret = `${h.namespace}/${h.secret}`;
    return [
      {
        id: `routes/certificate/${h.host}`,
        check: 'certificates',
        severity: left < Math.min(opts.criticalDays * DAY, limit / 2) ? 'critical' : 'warning',
        title:
          left <= 0
            ? t('certificates.expired.title', { host: h.host })
            : t('certificates.expiring.title', { host: h.host, age: ageText(left) }),
        cause:
          left <= 0
            ? t('routes.certificate.expired', { age: ageText(-left), secret })
            : t('routes.certificate.expiring', { secret }),
        actions: [],
      },
    ];
  });
}
