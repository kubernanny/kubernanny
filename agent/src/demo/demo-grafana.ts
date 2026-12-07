import { record } from '../modules/untrusted';

/** The demo cluster's Grafana: two dashboards, enough to show every kind of panel the app draws. */

const target = (expr: string, legendFormat = '', more: object = {}) => ({ refId: 'A', expr, legendFormat, ...more });
const thresholds = (warning: number, critical: number) => ({
  mode: 'absolute',
  steps: [
    { color: 'green', value: null },
    { color: 'yellow', value: warning },
    { color: 'red', value: critical },
  ],
});

interface DemoPanel {
  type: string;
  title: string;
  w: number;
  unit?: string;
  defaults?: object;
  targets: object[];
  more?: object;
}

const panels = (all: (DemoPanel | string)[]) =>
  all.map((p, i) =>
    typeof p === 'string'
      ? { id: i + 1, type: 'row', title: p, gridPos: { x: 0, y: i, w: 24 } }
      : {
          id: i + 1,
          type: p.type,
          title: p.title,
          gridPos: { x: 0, y: i, w: p.w },
          fieldConfig: { defaults: { ...(p.unit ? { unit: p.unit } : {}), ...p.defaults } },
          targets: p.targets.map((t, n) => ({ ...t, refId: String.fromCharCode(65 + n) })),
          ...p.more,
        },
  );

const DASHBOARDS = [
  {
    uid: 'shop-api',
    title: 'Shop API',
    folder: 'Shop',
    tags: ['api', 'shop'],
    variables: [],
    panels: panels([
      'Service health',
      {
        type: 'stat',
        title: 'Health check',
        w: 6,
        defaults: {
          mappings: [{ type: 'value', options: { 0: { text: 'DOWN' }, 1: { text: 'UP' } } }],
          thresholds: {
            mode: 'absolute',
            steps: [
              { color: 'red', value: null },
              { color: 'green', value: 1 },
            ],
          },
        },
        targets: [target('demo_up')],
      },
      {
        type: 'stat',
        title: 'Error share',
        w: 6,
        unit: 'percentunit',
        defaults: { decimals: 1, thresholds: thresholds(0.01, 0.05) },
        targets: [target('demo_error_share')],
      },
      {
        type: 'timeseries',
        title: 'Requests by status',
        w: 12,
        unit: 'reqps',
        defaults: { custom: { stacking: { mode: 'normal' } } },
        targets: [target('demo_requests', '{{status}}')],
      },
      {
        type: 'timeseries',
        title: 'Latency',
        w: 12,
        unit: 's',
        targets: [target('demo_p50', 'p50'), target('demo_p95', 'p95'), target('demo_p99', 'p99')],
      },
      'Routes',
      {
        type: 'bargauge',
        title: 'Mean time per route',
        w: 12,
        unit: 's',
        defaults: { min: 0, thresholds: thresholds(0.3, 1) },
        targets: [target('demo_route_seconds', '{{route}}')],
      },
      {
        type: 'table',
        title: 'Calls per route',
        w: 12,
        targets: [target('demo_route_calls'), target('demo_route_seconds')],
        more: {
          options: { sortBy: [{ displayName: 'Calls', desc: true }] },
          transformations: [
            { id: 'merge', options: {} },
            {
              id: 'organize',
              options: {
                excludeByName: { Time: true },
                indexByName: { route: 0, 'Value #A': 1, 'Value #B': 2 },
                renameByName: { route: 'Route', 'Value #A': 'Calls', 'Value #B': 'Mean time' },
              },
            },
          ],
          fieldConfig: {
            defaults: {},
            overrides: [
              {
                matcher: { id: 'byName', options: 'Calls' },
                properties: [
                  { id: 'unit', value: 'short' },
                  { id: 'decimals', value: 0 },
                ],
              },
              { matcher: { id: 'byName', options: 'Mean time' }, properties: [{ id: 'unit', value: 's' }] },
            ],
          },
        },
      },
      { type: 'heatmap', title: 'Latency distribution', w: 24, targets: [target('demo_buckets')] },
    ]),
  },
  {
    uid: 'nodes',
    title: 'Nodes',
    folder: 'Cluster',
    tags: ['node-exporter'],
    variables: [
      {
        name: 'node',
        label: 'Node',
        type: 'query',
        query: 'label_values(demo_cpu, node)',
        multi: true,
        includeAll: true,
        current: { value: ['$__all'] },
      },
    ],
    panels: panels([
      {
        type: 'timeseries',
        title: 'CPU',
        w: 12,
        unit: 'percentunit',
        defaults: { min: 0, max: 1 },
        targets: [target('demo_cpu{node=~"$node"}', '{{node}}')],
      },
      {
        type: 'timeseries',
        title: 'Network received',
        w: 12,
        unit: 'Bps',
        targets: [target('demo_net{node=~"$node"}', '{{node}}')],
      },
      {
        type: 'gauge',
        title: 'Root disk used',
        w: 24,
        unit: 'percentunit',
        defaults: { min: 0, max: 1, thresholds: thresholds(0.8, 0.9) },
        targets: [target('demo_disk{node=~"$node"}', '{{node}}')],
      },
    ]),
  },
];

type Shape = { labels: Record<string, string>; base: number; amp: number }[];

function shapes(metric: string, nodes: string[], broken: boolean): Shape {
  const one = (base: number, amp: number): Shape => [{ labels: {}, base, amp }];
  const routes = ['/checkout', '/products', '/products/:id', '/cart', '/search'];
  switch (metric) {
    case 'demo_up':
      return one(1, 0);
    case 'demo_error_share':
      return one(broken ? 0.064 : 0.002, 0.001);
    case 'demo_requests':
      return [
        { labels: { status: '2xx' }, base: 42, amp: 14 },
        { labels: { status: '4xx' }, base: 2.4, amp: 0.8 },
        { labels: { status: '5xx' }, base: broken ? 3 : 0.1, amp: 0.1 },
      ];
    case 'demo_p50':
      return one(0.045, 0.01);
    case 'demo_p95':
      return one(0.21, 0.06);
    case 'demo_p99':
      return one(0.62, 0.2);
    case 'demo_route_seconds':
      return routes.map((route, i) => ({ labels: { route }, base: [0.42, 0.08, 0.05, 0.06, 0.31][i]!, amp: 0 }));
    case 'demo_route_calls':
      return routes.map((route, i) => ({ labels: { route }, base: [1840, 61_200, 148_900, 9730, 22_410][i]!, amp: 0 }));
    case 'demo_cpu':
      return nodes.map((node, i) => ({ labels: { node }, base: 0.28 + i * 0.12, amp: 0.1 }));
    case 'demo_net':
      return nodes.map((node, i) => ({ labels: { node }, base: 2.4e6 / (i + 1), amp: 1e6 / (i + 1) }));
    case 'demo_disk':
      return nodes.map((node, i) => ({ labels: { node }, base: 0.46 + i * 0.13, amp: 0 }));
    default:
      return [];
  }
}

/** Answers the few Grafana paths the agent asks for; undefined for any other. */
export function grafanaAnswer(path: string, nodes: string[], broken: boolean): unknown {
  const url = new URL(path, 'http://x');
  if (url.pathname === '/api/search') {
    const q = (url.searchParams.get('query') ?? '').toLowerCase();
    return DASHBOARDS.filter((d) => d.title.toLowerCase().includes(q)).map((d) => ({
      uid: d.uid,
      title: d.title,
      folderTitle: d.folder,
      tags: d.tags,
    }));
  }
  if (url.pathname === '/api/frontend/settings') {
    return {
      defaultDatasource: 'Prometheus',
      datasources: { Prometheus: { uid: 'prometheus', type: 'prometheus' } },
    };
  }
  if (url.pathname.endsWith('/label/node/values')) {
    return { status: 'success', data: nodes };
  }
  if (url.pathname === '/api/ds/query') {
    const body = record(JSON.parse(url.searchParams.get('body') ?? '{}'));
    const from = Number(body.from);
    const to = Number(body.to);
    const queries = body.queries as { refId: string; expr: string; instant: boolean; intervalMs: number }[];
    return {
      results: Object.fromEntries(
        queries.map((q) => {
          const only = /node=~"([^"]*)"/.exec(q.expr)?.[1]?.replace(/\\\\/g, '\\');
          const picked = only ? nodes.filter((n) => new RegExp(`^(?:${only})$`).test(n)) : nodes;
          const times = q.instant
            ? [to]
            : Array.from({ length: Math.floor((to - from) / q.intervalMs) + 1 }, (_, i) => from + i * q.intervalMs);
          return [
            q.refId,
            {
              frames: shapes(q.expr.split('{')[0]!, picked, broken).map((s, i) => ({
                schema: {
                  fields: [
                    { name: 'Time', type: 'time' },
                    { name: 'Value', type: 'number', labels: s.labels },
                  ],
                },
                data: {
                  values: [
                    times,
                    times.map(
                      (t) => s.base + s.amp * (Math.sin(t / 9e6 + i) * 0.7 + Math.sin(t / 1.1e6 + i * 3) * 0.3),
                    ),
                  ],
                },
              })),
            },
          ];
        }),
      ),
    };
  }
  const dashboard = DASHBOARDS.find((d) => url.pathname === `/api/dashboards/uid/${d.uid}`);
  return dashboard
    ? {
        dashboard: {
          uid: dashboard.uid,
          title: dashboard.title,
          time: { from: 'now-6h', to: 'now' },
          panels: dashboard.panels,
          templating: { list: dashboard.variables },
        },
      }
    : undefined;
}
