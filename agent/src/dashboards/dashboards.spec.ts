import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Principal } from '../auth/devices.service';
import { Config, parseDashboards } from '../config';
import type { Detected } from '../discovery/discovery';
import type { KubeClient } from '../kube/kube-client';
import { DashboardsService } from './dashboards.service';
import { GrafanaApi, GrafanaError, grafanaFor, GrafanaHttp } from './grafana-client';
import {
  customValues,
  dashboardRegex,
  filterValues,
  interpolate,
  parseVariableQuery,
  readDashboard,
  reduce,
  Scope,
  seriesName,
  thresholdTone,
} from './grafana-model';

const WHO = { kind: 'device', id: 'd1', name: 'Phone' } as Principal;
const panel = (id: number, type: string, more: object = {}) => ({
  id,
  type,
  title: `p${id}`,
  gridPos: { x: 0, y: id, w: 12 },
  targets: [{ refId: 'A', expr: 'up' }],
  ...more,
});
const answer = (panels: object[], variables: object[] = []) => ({
  dashboard: { uid: 'd', title: 'D', time: { from: 'now-24h' }, panels, templating: { list: variables } },
});

afterEach(() => vi.unstubAllGlobals());

describe('reading a dashboard', () => {
  it('keeps the order, the rows and the panels inside collapsed rows', () => {
    const d = readDashboard(
      answer([
        panel(3, 'stat'),
        { id: 2, type: 'row', title: 'Open', gridPos: { y: 2 } },
        { id: 9, type: 'row', title: 'Closed', gridPos: { y: 9 }, panels: [panel(10, 'table')] },
        panel(1, 'timeseries'),
      ]),
    )!;
    expect(d.panels.map((p) => [p.id, p.kind, p.row])).toEqual([
      [1, 'series', undefined],
      [3, 'values', 'Open'],
      [10, 'table', 'Closed'],
    ]);
    expect(d.minutes).toBe(1440);
  });

  it('leaves to Grafana what it would show wrongly', () => {
    const d = readDashboard(
      answer([
        panel(1, 'heatmap'),
        panel(2, 'timeseries', { transformations: [{ id: 'calculateField' }] }),
        panel(3, 'timeseries', { transformations: [{ id: 'calculateField', disabled: true }] }),
        panel(4, 'stat', { options: { reduceOptions: { calcs: ['stdDev'] } } }),
        panel(5, 'stat', { targets: [{ refId: 'A', rawSql: 'select 1' }] }),
        panel(6, 'table', { transformations: [{ id: 'merge' }, { id: 'organize' }] }),
      ]),
    )!;
    expect(d.panels.map((p) => p.reason)).toEqual([
      'type',
      'transform',
      undefined,
      'transform',
      'datasource',
      undefined,
    ]);
  });

  it('survives anything in place of a dashboard', () => {
    expect(readDashboard(null)).toBeNull();
    expect(readDashboard({ dashboard: { uid: 'x', panels: 'no', templating: 3 } })?.panels).toEqual([]);
    expect(readDashboard(answer([{ id: {}, type: [] }, panel(1, 'stat', { fieldConfig: 'x' })]))?.panels).toHaveLength(
      1,
    );
  });

  it('shows text panels without their markup', () => {
    const [p] = readDashboard(
      answer([panel(1, 'text', { options: { content: '# Hi\n<script>x</script> [docs](https://a.example)' } })]),
    )!.panels;
    expect(p!.text).toBe('Hi x docs');
  });
});

describe('variables', () => {
  const scope: Scope = new Map([
    ['one', { values: ['a"b\\c'] }],
    ['many', { values: ['a.b', 'c'], regex: true }],
    ['all', { values: ['.+'], raw: true }],
  ]);

  it('fills them in like Grafana and leaves its own and label_replace groups alone', () => {
    expect(interpolate('x{a="$one"}', scope)).toBe('x{a="a\\"b\\\\c"}');
    expect(interpolate('x{a=~"${many}",b=~"[[all]]"}', scope)).toBe('x{a=~"(a\\\\.b|c)",b=~".+"}');
    expect(interpolate('${many:pipe} ${many:csv}', scope)).toBe('a.b|c a.b,c');
    const own = 'rate(x[$__rate_interval]) label_replace(y, "a", "$1xx", "b", "(.).*")';
    expect(interpolate(own, scope)).toBe(own);
  });

  it('reads label_values and query_result', () => {
    expect(parseVariableQuery('label_values(up{job="a", b="c"}, instance)')).toEqual({
      kind: 'labels',
      label: 'instance',
      match: 'up{job="a", b="c"}',
    });
    expect(parseVariableQuery('label_values(namespace)')).toEqual({ kind: 'labels', label: 'namespace' });
    expect(parseVariableQuery('query_result(topk(3, up))')).toEqual({ kind: 'result', expr: 'topk(3, up)' });
    expect(parseVariableQuery('metrics(up)')).toBeNull();
  });

  it('filters by the regex', () => {
    expect(filterValues(['a-1', 'b-2', 'a-3'], '/a-(\\d)/')).toEqual(['1', '3']);
    expect(customValues('1m, Five : 5m,a\\,b')).toEqual(['1m', '5m', 'a,b']);
  });

  it.each(['(a+)+$', '(a|a)*$', '((a)*)*$', '(a|aa)+$'])('stops %s instead of stalling the agent', (pattern) => {
    const started = Date.now();
    const re = dashboardRegex(`/${pattern}/`)!;
    const evil = `${'a'.repeat(200)}!`;
    for (let i = 0; i < 1000; i++) {
      expect(re.exec(evil)).toBeNull();
    }
    expect(filterValues([evil, evil], `/${pattern}/`)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('spends a bounded time on any number of patterns, and recovers a minute later', () => {
    const clock = vi.spyOn(performance, 'now');
    const real = performance.timeOrigin;
    let later = 120_000;
    clock.mockImplementation(() => Date.now() - real + later);
    const evil = `${'a'.repeat(200)}!`;
    const started = Date.now();
    for (let i = 0; i < 5000; i++) {
      expect(dashboardRegex(`/(a|a)*${i}$/`)!.exec(evil)).toBeNull();
    }
    expect(Date.now() - started).toBeLessThan(4000);
    expect(dashboardRegex('/fine/')!.exec('fine')).toBeNull();
    later += 61_000;
    expect(dashboardRegex('/fine/')!.exec('fine')?.[0]).toBe('fine');
    clock.mockRestore();
  });
});

describe('values', () => {
  it('reduces and judges like Grafana', () => {
    expect(reduce([[1, 2], [2, 6], [3, null]], 'lastNotNull')).toBe(6); // prettier-ignore
    expect(reduce([[1, 2], [2, 6], [3, null]], 'mean')).toBe(4); // prettier-ignore
    expect(reduce([], 'lastNotNull')).toBeNull();
    const steps = [
      { from: -Infinity, tone: 'ok' as const },
      { from: 0.8, tone: 'critical' as const },
    ];
    expect(thresholdTone(0.5, { thresholds: { percent: false, steps } })).toBe('ok');
    expect(thresholdTone(0.8, { thresholds: { percent: false, steps } })).toBe('critical');
    expect(thresholdTone(null, { thresholds: { percent: false, steps } })).toBeUndefined();
  });

  it('names series by their legend, else by what tells them apart', () => {
    const a = { refId: 'A', labels: { job: 'x', pod: 'a' }, points: [] };
    const b = { refId: 'A', labels: { job: 'x', pod: 'b' }, points: [] };
    expect(seriesName(a, '{{pod}} of {{ job }}', [a, b])).toBe('a of x');
    expect(seriesName(a, '__auto', [a, b])).toBe('a');
  });
});

describe('DashboardsService', () => {
  class FakeGrafana implements GrafanaApi {
    readonly gets: string[] = [];
    readonly queries: { queries: { expr: string; instant: boolean; datasource: { uid: string } }[] }[] = [];
    constructor(
      private readonly dashboard: unknown,
      private readonly results: unknown = {},
    ) {}
    get(path: string): Promise<unknown> {
      this.gets.push(path);
      if (path.startsWith('/api/search')) {
        return Promise.resolve([{ uid: 'd', title: 'D', folderTitle: 'F', tags: ['t', 1] }, { uid: 'other' }, 'x']);
      }
      if (path === '/api/frontend/settings') {
        return Promise.resolve({
          defaultDatasource: 'Prom',
          datasources: { Prom: { uid: 'p1', type: 'prometheus' }, DB: { uid: 'sql', type: 'postgres' } },
        });
      }
      if (path.includes('/label/ns/values')) {
        return Promise.resolve({ data: ['b', 'a'] });
      }
      return path === '/api/dashboards/uid/d' ? Promise.resolve(this.dashboard) : Promise.reject(new GrafanaError(404));
    }
    query(body: object): Promise<unknown> {
      this.queries.push(body as never);
      return Promise.resolve({ results: this.results });
    }
  }
  const frame = (labels: object, value: number) => ({
    schema: { fields: [{ type: 'time' }, { type: 'number', labels }] },
    data: { values: [[1000], [value]] },
  });
  const service = (api: GrafanaApi, config: Partial<Config> = {}) =>
    new DashboardsService(
      {} as KubeClient,
      { dashboards: true, ...config } as Config,
      () => [],
      () => api,
    );
  const NS = {
    name: 'ns',
    type: 'query',
    query: 'label_values(up, ns)',
    multi: true,
    includeAll: true,
    current: { value: ['$__all'] },
  };

  it('answers 403 when switched off', async () => {
    const s = service(new FakeGrafana(answer([])), { dashboards: false });
    expect(s.features()).toEqual({ enabled: false });
    await expect(s.search('')).rejects.toMatchObject({ status: 403 });
    await expect(s.view('d', 60, {}, WHO)).rejects.toMatchObject({ status: 403 });
    await expect(s.panel('d', 1, 60, {})).rejects.toMatchObject({ status: 403 });
  });

  it('shows only the dashboards the deployment names', async () => {
    const api = new FakeGrafana(answer([panel(1, 'stat')]));
    expect(await service(api, { dashboardsOnly: ['d'] }).search('x')).toEqual([
      { uid: 'd', title: 'D', folder: 'F', tags: ['t', '1'] },
    ]);
    const other = service(api, { dashboardsOnly: ['other'] });
    await expect(other.view('d', 60, {}, WHO)).rejects.toMatchObject({ status: 404 });
    await expect(other.panel('d', 1, 60, {})).rejects.toMatchObject({ status: 404 });
    await expect(service(api).view('../admin', 60, {}, WHO)).rejects.toMatchObject({ status: 400 });
  });

  it('takes a variable value only when it was on offer, so a device cannot write a query', async () => {
    const api = new FakeGrafana(
      answer([panel(1, 'timeseries', { targets: [{ refId: 'A', expr: 'up{ns=~"$ns"}' }] })], [NS]),
    );
    const s = service(api);
    const view = await s.view('d', undefined, {}, WHO);
    expect(view.minutes).toBe(1440);
    expect(view.variables).toEqual([
      { name: 'ns', label: 'ns', all: true, current: ['$__all'], options: [{ value: 'a', text: 'a' }, { value: 'b', text: 'b' }] }, // prettier-ignore
    ]);
    await s.panel('d', 1, 60, { ns: 'b' });
    await s.panel('d', 1, 60, { ns: '"} or secret_metric{x="' });
    await s.panel('d', 1, 60, { __proto__: 'x', other: 'y' });
    expect(api.queries.map((q) => q.queries[0]!.expr)).toEqual(['up{ns=~"b"}', 'up{ns=~"(a|b)"}', 'up{ns=~"(a|b)"}']);
    expect(api.queries[0]!.queries[0]!.datasource.uid).toBe('p1');
    // One dashboard read for all of it.
    expect(api.gets.filter((g) => g === '/api/dashboards/uid/d')).toHaveLength(1);
  });

  it('merges the queries of a table by their labels, renamed, sorted and with their units', async () => {
    const table = panel(1, 'table', {
      targets: [
        { refId: 'A', expr: 'a' },
        { refId: 'B', expr: 'b' },
      ],
      options: { sortBy: [{ displayName: 'Calls', desc: true }] },
      transformations: [
        { id: 'merge' },
        {
          id: 'organize',
          options: {
            excludeByName: { job: true },
            indexByName: { route: 0, 'Value #A': 1 },
            renameByName: { 'Value #A': 'Calls' },
          },
        },
      ],
      fieldConfig: {
        defaults: {},
        overrides: [{ matcher: { id: 'byName', options: 'Calls' }, properties: [{ id: 'unit', value: 'short' }] }],
      },
    });
    const api = new FakeGrafana(answer([table]), {
      A: { frames: [frame({ route: '/a', job: 'j' }, 1), frame({ route: '/b', job: 'j' }, 5)] },
      B: { frames: [frame({ route: '/a', job: 'j' }, 9)] },
    });
    const data = await service(api).panel('d', 1, 60, {});
    expect(api.queries[0]!.queries.every((q) => q.instant)).toBe(true);
    expect(data.table).toEqual({
      columns: [{ name: 'route' }, { name: 'Calls', unit: 'short' }, { name: 'Value #B' }],
      rows: [['/b', 5, null], ['/a', 1, 9]], // prettier-ignore
    });
  });

  it('says so when a panel reads from another kind of data source, and passes on what a query failed with', async () => {
    const sql = panel(1, 'stat', { datasource: { uid: 'sql', type: 'postgres' } });
    const api = new FakeGrafana(answer([sql, panel(2, 'stat')]), { A: { error: 'parse error' } });
    expect((await service(api).panel('d', 1, 60, {})).error).toEqual({
      $t: 'dashboards.otherSource',
      p: { type: 'postgres' },
    });
    expect(api.queries).toHaveLength(0);
    expect((await service(api).panel('d', 2, 60, {})).error).toEqual({ $t: 'raw', p: { text: 'parse error' } });
  });

  it('turns a refused token into an answer that says what to do', async () => {
    const denied: GrafanaApi = {
      get: () => Promise.reject(new GrafanaError(401)),
      query: () => Promise.reject(new GrafanaError(401)),
    };
    await expect(service(denied).search('')).rejects.toMatchObject({
      status: 502,
      response: { code: 'GRAFANA_DENIED' },
    });
  });
});

describe('the token', () => {
  it('needs an address, and is never sent to a Grafana that was only detected', async () => {
    expect(() => parseDashboards({ DASHBOARDS: 'on', GRAFANA_TOKEN: 't' }, false)).toThrow('DASHBOARDS_URL');
    expect(() => parseDashboards({ DASHBOARDS: 'on', DASHBOARDS_URL: 'http://grafana.example' }, false)).toThrow(
      'https',
    );
    expect(() => parseDashboards({ DASHBOARDS: 'on', DASHBOARDS_ONLY: 'a/b' }, false)).toThrow('uid');
    expect(parseDashboards({ GRAFANA_TOKEN: 't' }, false)).toEqual({ dashboards: false });

    const fetched = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(new Response('[]')));
    vi.stubGlobal('fetch', fetched);
    const detected = [
      {
        entry: { id: 'grafana' },
        services: [{ metadata: { name: 'g', namespace: 'm' }, spec: { ports: [{ port: 80 }] } }],
      },
    ] as unknown as Detected[];
    const kube = { inCluster: true } as KubeClient;
    await grafanaFor(kube, { grafanaToken: 't' } as Config, detected)!.get('/api/search');
    await new GrafanaHttp('https://g.example', 't').get('/api/search');
    const [found, named] = fetched.mock.calls;
    expect(found![0]).toBe('http://g.m.svc:80/api/search');
    expect(found![1].headers).not.toHaveProperty('authorization');
    expect(named![1]).toMatchObject({ redirect: 'error', headers: { authorization: 'Bearer t' } });
  });
});
