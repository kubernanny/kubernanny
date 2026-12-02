import { describe, expect, it } from 'vitest';

import type { Detected } from '../../discovery/discovery';
import { de } from '../../testing/i18n';
import { Prometheus, PromSample } from '../service-proxy';
import { ModuleContext } from '../types';
import { evaluateErrorRates, routeTraffic } from './ingress-errors';
import { IngressNginxIntegration } from './ingress-nginx';
import { TraefikIntegration } from './traefik';

/** Answers `sum by (…)` queries from a table: [labels, requests, 5xx]. */
function fakeProm(
  metric: string,
  rows: [Record<string, string>, number, number][],
): Prometheus & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    async query(expr: string): Promise<PromSample[]> {
      queries.push(expr);
      if (!expr.includes(metric)) {
        return [];
      }
      return rows.map(([metric, total, errors]) => ({ metric, value: expr.includes('5..') ? errors : total }));
    },
  } as unknown as Prometheus & { queries: string[] };
}

const ctx = (prom: Prometheus | null) => ({ prom }) as unknown as ModuleContext;
const det = {} as Detected;

describe('evaluateErrorRates', () => {
  it('ignores quiet routes, however high their share', () => {
    expect(evaluateErrorRates('traefik', [{ route: 'r', requests: 199, errors: 150 }])).toEqual([]);
    expect(evaluateErrorRates('traefik', [{ route: 'r', requests: 5000, errors: 9 }])).toEqual([]);
  });

  it('warns above 5 % and is critical above 25 %, worst first', () => {
    const issues = evaluateErrorRates('traefik', [
      { route: 'a', requests: 1000, errors: 50 },
      { route: 'b', requests: 1000, errors: 51 },
      { route: 'c', requests: 1000, errors: 260 },
    ]);
    expect(issues.map((i) => [i.id, i.severity])).toEqual([
      ['traefik/errors/c', 'critical'],
      ['traefik/errors/b', 'warning'],
    ]);
    expect(de(issues[1]!.title)).toBe('b: 5 % Serverfehler');
  });
});

describe('Traefik and ingress-nginx', () => {
  it('without Prometheus check only the workloads, and say so', async () => {
    const r = await new TraefikIntegration().run(ctx(null), det, () => true);
    expect(r.issues).toEqual([]);
    expect(de(r.summary)).toBe('Ohne Prometheus nur die Pods geprüft');
  });

  it('Traefik reads router metrics, without its internal routers', async () => {
    const prom = fakeProm('traefik_router_requests_total', [[{ router: 'web@kubernetes' }, 1000, 400]]);
    const r = await new TraefikIntegration().run(ctx(prom), det, () => true);
    expect(r.issues.map((i) => [i.id, i.severity])).toEqual([['traefik/errors/web@kubernetes', 'critical']]);
    expect(prom.queries[0]).toBe(
      'sum by (router) (increase(traefik_router_requests_total{router!~".*@internal"}[15m]))',
    );
    expect(prom.queries[1]).toContain('code=~"5.."');
  });

  it('Traefik falls back to service metrics when routers carry no labels', async () => {
    const prom = fakeProm('traefik_service_requests_total', [[{ service: 'shop-api@kubernetes' }, 800, 80]]);
    const r = await new TraefikIntegration().run(ctx(prom), det, () => true);
    expect(r.issues.map((i) => i.id)).toEqual(['traefik/errors/shop-api@kubernetes']);
  });

  it('ingress-nginx groups by namespace and Ingress', async () => {
    const prom = fakeProm('nginx_ingress_controller_requests', [
      [{ namespace: 'shop', ingress: 'api' }, 600, 60],
      [{ namespace: 'shop', ingress: 'web' }, 600, 1],
    ]);
    const r = await new IngressNginxIntegration().run(ctx(prom), det, () => true);
    expect(r.issues.map((i) => [i.id, i.severity])).toEqual([['ingress-nginx/errors/shop/api', 'warning']]);
    expect(prom.queries[1]).toBe(
      'sum by (namespace, ingress) (increase(nginx_ingress_controller_requests{ingress!="",status=~"5.."}[15m]))',
    );
  });

  it('joins requests and errors per route', async () => {
    const prom = fakeProm('m', [[{ router: 'x' }, 10, 2]]);
    expect(await routeTraffic(prom, 'm', ['router'], 'code')).toEqual([{ route: 'x', requests: 10, errors: 2 }]);
  });
});

describe('the evidence behind a 5xx issue', () => {
  const NOW = new Date('2026-12-02T18:20:00Z');
  const pod = (name: string, ready: boolean, finishedAt?: string, reason = 'OOMKilled') =>
    ({
      metadata: {
        name,
        namespace: 'default',
        labels: { app: 'web', 'pod-template-hash': 'abc12' },
        ownerReferences: [{ kind: 'ReplicaSet', name: 'pantrist-web-app-chart-abc12' }],
      },
      status: {
        phase: 'Running',
        conditions: [{ type: 'Ready', status: ready ? 'True' : 'False' }],
        containerStatuses: [
          {
            name: 'web',
            restartCount: finishedAt ? 1 : 0,
            lastState: finishedAt ? { terminated: { reason, finishedAt } } : {},
          },
        ],
      },
    }) as never;
  const inv = {
    services: [
      {
        metadata: { name: 'pantrist-web-app-chart', namespace: 'default' },
        spec: { selector: { app: 'web' }, ports: [{ port: 4000 }] },
      },
      // A longer name with the same prefix must not be taken for it.
      {
        metadata: { name: 'pantrist-web-app-chart-api', namespace: 'default' },
        spec: { selector: { app: 'api' }, ports: [{ port: 4000 }] },
      },
    ],
    pods: [pod('web-1', true), pod('web-2', false, '2026-12-02T18:12:00Z')],
    ingresses: [],
    ingressRoutes: [],
  } as never;
  const route = 'default-pantrist-web-app-chart-4000@kubernetes';

  it('names the codes, the last minutes, the answer time and the backend, and says what the main code means', () => {
    const [issue] = evaluateErrorRates('traefik', [{ route, requests: 483, errors: 82 }], {
      codes: new Map([[route, { '502': 70, '504': 12 }]]),
      recent: new Map([[route, 0.12]]),
      p95: new Map([[route, 0.98]]),
      inv,
      now: NOW,
    });
    expect(de(issue!.title)).toBe(`${route}: 17 % Serverfehler`);
    expect(issue!.facts!.map((f) => [de(f.label), typeof f.value === 'string' ? f.value : de(f.value)])).toEqual([
      ['Statuscodes', '502 × 70, 504 × 12'],
      ['Letzte 5 Minuten', '12 %'],
      ['Antwortzeit (p95)', '980 ms'],
      ['Backend', 'Deployment pantrist-web-app-chart, 1/2 bereit'],
      ['Neustarts (15 min)', '1 (OOMKilled)'],
    ]);
    const cause = de(issue!.cause);
    expect(cause).toContain('82 von 483 Anfragen');
    expect(cause).toContain('Meist 502');
    expect(cause).toContain('einmal neu gestartet (OOMKilled)');
    expect(issue!.logs).toEqual({
      namespace: 'default',
      workload: { kind: 'Deployment', name: 'pantrist-web-app-chart' },
      pods: ['web-1', 'web-2'],
      from: '2026-12-02T18:05:00.000Z',
    });
  });

  it('says so when the backend looks healthy: then the error is in the app', () => {
    const healthy = { ...(inv as object), pods: [pod('web-1', true)] } as never;
    const [issue] = evaluateErrorRates('traefik', [{ route, requests: 483, errors: 82 }], {
      codes: new Map([[route, { '500': 82 }]]),
      inv: healthy,
      now: NOW,
    });
    expect(de(issue!.cause)).toContain('Meist 500');
    expect(de(issue!.cause)).toContain('Der Fehler kommt eher aus der App');
  });

  it('finds the backend of an ingress-nginx route and of an Ingress router, and nothing for an unknown route', () => {
    const withIngress = {
      ...(inv as object),
      ingresses: [
        {
          metadata: { name: 'web', namespace: 'default' },
          spec: { rules: [{ http: { paths: [{ backend: { service: { name: 'pantrist-web-app-chart' } } }] } }] },
        },
      ],
    } as never;
    const nginx = evaluateErrorRates('ingress-nginx', [{ route: 'default/web', requests: 500, errors: 100 }], {
      inv: withIngress,
      now: NOW,
    });
    expect(nginx[0]!.logs?.pods).toEqual(['web-1', 'web-2']);
    const router = evaluateErrorRates(
      'traefik',
      [{ route: 'default-web-www-example-com@kubernetes', requests: 500, errors: 100 }],
      { inv: withIngress, now: NOW },
    );
    expect(router[0]!.logs?.workload).toEqual({ kind: 'Deployment', name: 'pantrist-web-app-chart' });
    const unknown = evaluateErrorRates('traefik', [{ route: 'x@file', requests: 500, errors: 100 }], { inv, now: NOW });
    expect(unknown[0]!.logs).toBeUndefined();
  });

  it('asks Prometheus for the evidence only when a route fails', async () => {
    const quiet = fakeProm('traefik_router_requests_total', [[{ router: 'web@kubernetes' }, 1000, 1]]);
    await new TraefikIntegration().run(ctx(quiet), det, () => true);
    expect(quiet.queries).toHaveLength(2);
    const failing = fakeProm('traefik_router_requests_total', [[{ router: 'web@kubernetes' }, 1000, 400]]);
    await new TraefikIntegration().run(ctx(failing), det, () => true);
    expect(failing.queries.some((q) => q.startsWith('histogram_quantile(0.95'))).toBe(true);
    expect(failing.queries.some((q) => q.includes('traefik_router_request_duration_seconds_bucket'))).toBe(true);
  });
});
