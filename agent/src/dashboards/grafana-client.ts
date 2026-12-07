import type { Config } from '../config';
import { type Detected, servicePort } from '../discovery/discovery';
import type { KubeClient } from '../kube/kube-client';
import { ServiceHttp } from '../modules/service-proxy';
import { readCapped } from '../util/read-capped';

/** Dashboards are a few hundred KB, an answer to a panel's queries less; anything far beyond is refused. */
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

const PORTS = [80, 3000, 'http-web', 'service', 'http'];

/** Grafana answered with an error status. */
export class GrafanaError extends Error {
  constructor(readonly status: number) {
    super(`Grafana answered ${status}`);
  }
}

/** The few calls the agent makes to Grafana: reads, and queries a dashboard already contains. */
export interface GrafanaApi {
  get(path: string): Promise<unknown>;
  /** POST /api/ds/query: runs queries, changes nothing. */
  query(body: object): Promise<unknown>;
}

/** No redirects (a redirect could carry the token elsewhere), bounded in time and size. */
export class GrafanaHttp implements GrafanaApi {
  constructor(
    private readonly base: string,
    private readonly token?: string,
  ) {}

  get(path: string): Promise<unknown> {
    return this.call('GET', path);
  }

  query(body: object): Promise<unknown> {
    return this.call('POST', '/api/ds/query', body);
  }

  private async call(method: 'GET' | 'POST', path: string, body?: object): Promise<unknown> {
    const res = await fetch(`${this.base}${path}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        accept: 'application/json',
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    // A query that failed answers 400 (or 207 for some of several) with the reason per query in the usual shape.
    if (!res.ok && !(body && res.status === 400)) {
      await res.body?.cancel();
      throw new GrafanaError(res.status);
    }
    return JSON.parse(await readCapped(res, MAX_RESPONSE_BYTES)) as unknown;
  }
}

/** The demo's Grafana answers through the demo cluster, like its Prometheus. */
class DemoGrafana implements GrafanaApi {
  constructor(private readonly http: ServiceHttp) {}

  get(path: string): Promise<unknown> {
    return this.http.get(path);
  }

  query(body: object): Promise<unknown> {
    return this.http.get(`/api/ds/query?${new URLSearchParams({ body: JSON.stringify(body) })}`);
  }
}

/**
 * DASHBOARDS_URL with the token, else the detected Grafana without one
 * (anonymous access): detection goes by image, and any pod could carry that,
 * so the token only ever goes to the address the deployment names.
 */
export function grafanaFor(kube: KubeClient, config: Config, detected: Detected[]): GrafanaApi | null {
  if (config.dashboardsUrl) {
    return new GrafanaHttp(config.dashboardsUrl, config.grafanaToken);
  }
  if (config.disabledModules?.includes('grafana')) {
    return null;
  }
  const svc = detected.find((d) => d.entry.id === 'grafana')?.services[0];
  if (!svc) {
    return null;
  }
  if (config.demo) {
    const http = ServiceHttp.forService(kube, svc, PORTS);
    return http ? new DemoGrafana(http) : null;
  }
  const port = servicePort(svc, PORTS);
  return kube.inCluster && port
    ? new GrafanaHttp(`http://${svc.metadata.name}.${svc.metadata.namespace ?? 'default'}.svc:${port}`)
    : null;
}
