import type { Principal } from '../auth/devices.service';
import type { Config } from '../config';
import type { Detected } from '../discovery/discovery';
import { BadGatewayError, BadRequestError, ForbiddenError, NotFoundError } from '../http/errors';
import { raw, t, type Text } from '../i18n/text';
import type { KubeClient } from '../kube/kube-client';
import { Logger } from '../logger';
import { grafanaLink } from '../logs/logs.service';
import { list, record, str } from '../modules/untrusted';
import { logSafe } from '../util/log-safe';
import { GrafanaApi, GrafanaError, grafanaFor } from './grafana-client';
import {
  ALL,
  customValues,
  Dashboard,
  DataSourceRef,
  FieldOptions,
  filterValues,
  FrameSeries,
  interpolate,
  MAX_OPTIONS,
  optionsFor,
  Panel,
  PanelKind,
  parseVariableQuery,
  readDashboard,
  readFrames,
  reduce,
  references,
  Selection,
  seriesName,
  Target,
  thresholdTone,
  Tone,
  Unsupported,
  ValueMapping,
  Variable,
} from './grafana-model';

/** Time ranges the app offers, in minutes. */
export const RANGES = [60, 360, 1440, 10_080] as const;
/** Data sources whose queries answer with labelled numbers over time. Others may hold anything (SQL tables, log lines). */
const METRICS = new Set(['prometheus', 'loki']);
const MAX_DASHBOARDS = 500;
/** Points per series: more than a phone has room for. */
const POINTS = 240;
/** What the app gets per panel; the number left out goes along. */
const MAX_SERIES = 20;
const MAX_VALUES = 50;
const MAX_ROWS = 100;
/** Series read from one query before they are cut to the above. */
const MAX_READ = 1000;
/** Dashboards, data sources and variable values are kept this long: every panel of a dashboard needs them again. */
const CACHE_MS = 60_000;
const CACHE_ENTRIES = 50;

export interface DashboardFeatures {
  /** Switched on in the deployment, and a Grafana is known. */
  enabled: boolean;
  /** Grafana as the phone reaches it, for "Open in Grafana". */
  url?: string;
}

export interface DashboardItem {
  uid: string;
  title: string;
  folder?: string;
  tags: string[];
}

export interface DashboardVariable {
  name: string;
  label: string;
  options: { value: string; text: string }[];
  /** What is chosen; `["$__all"]` for all. */
  current: string[];
  /** "All" can be chosen. */
  all: boolean;
}

export interface DashboardView {
  uid: string;
  title: string;
  minutes: number;
  variables: DashboardVariable[];
  panels: {
    id: number;
    title: string;
    kind: PanelKind;
    reason?: Unsupported;
    width: number;
    row?: string;
    text?: string;
  }[];
}

type Shown = Pick<FieldOptions, 'unit' | 'decimals'>;

export interface PanelData {
  id: number;
  series?: (Shown & { name: string; points: [number, number | null][] })[];
  /** The series add up: drawn on top of each other. */
  stacked?: boolean;
  values?: (Shown & { name: string; value: number | null; tone?: Tone; min?: number; max?: number })[];
  table?: { columns: (Shown & { name: string })[]; rows: (string | number | null)[][] };
  mappings: ValueMapping[];
  /** Series, values or rows left out. */
  more: number;
  /** What Grafana or the data source said about a query that failed. */
  error?: Text;
}

interface DataSource {
  uid: string;
  name: string;
  type: string;
  isDefault: boolean;
}

interface Resolved {
  scope: Map<string, Selection>;
  variables: DashboardVariable[];
  sources: DataSource[];
}

/** What the app asked for: one value per variable it changed. */
export type Picked = Record<string, string>;

const shown = (o: FieldOptions): Shown => ({
  ...(o.unit ? { unit: o.unit } : {}),
  ...(o.decimals !== undefined ? { decimals: o.decimals } : {}),
});

/**
 * Grafana dashboards for the app (docs/DASHBOARDS.md). The request only
 * chooses: a dashboard, one of its panels, a time range, and for a variable
 * one of the values the agent offered. The queries come from the dashboard as
 * Grafana has it, so a device can never send one of its own.
 */
export class DashboardsService {
  private readonly logger = new Logger('Dashboards');
  private readonly cache = new Map<string, { at: number; value: Promise<unknown> }>();

  constructor(
    private readonly kube: KubeClient,
    private readonly config: Config,
    private readonly detected: () => Detected[],
    private readonly connect: typeof grafanaFor = grafanaFor,
  ) {}

  features(): DashboardFeatures {
    const url = grafanaLink(this.config, this.detected());
    return this.config.dashboards === true && this.connect(this.kube, this.config, this.detected())
      ? { enabled: true, ...(url ? { url } : {}) }
      : { enabled: false };
  }

  async search(query: string | undefined): Promise<DashboardItem[]> {
    const api = this.api();
    const params = new URLSearchParams({ type: 'dash-db', limit: String(MAX_DASHBOARDS) });
    if (query) {
      params.set('query', query);
    }
    for (const uid of this.config.dashboardsOnly ?? []) {
      params.append('dashboardUIDs', uid);
    }
    const answer = await this.ask(() => api.get(`/api/search?${params}`));
    return list(answer, MAX_DASHBOARDS)
      .map(record)
      .flatMap((d): DashboardItem[] => {
        const uid = str(d.uid, 100);
        const folder = str(d.folderTitle, 200);
        return uid && this.allowed(uid)
          ? [
              {
                uid,
                title: str(d.title, 200) ?? uid,
                ...(folder ? { folder } : {}),
                tags: list(d.tags, 10)
                  .map((x) => str(x, 50))
                  .filter((x): x is string => Boolean(x)),
              },
            ]
          : [];
      });
  }

  async view(uid: string, minutes: number | undefined, picked: Picked, who: Principal): Promise<DashboardView> {
    const api = this.api();
    const dashboard = await this.dashboard(api, uid);
    const range = rangeOf(minutes ?? dashboard.minutes);
    const { variables } = await this.resolve(api, dashboard, range, picked);
    this.logger.log(`dashboard ${logSafe(uid)} opened by "${who.name}" (${who.id})`);
    return {
      uid: dashboard.uid,
      title: dashboard.title,
      minutes: range,
      variables,
      panels: dashboard.panels.map(({ id, title, kind, reason, width, row, text }) => ({
        id,
        title,
        kind,
        width,
        ...(reason ? { reason } : {}),
        ...(row ? { row } : {}),
        ...(text ? { text } : {}),
      })),
    };
  }

  async panel(uid: string, id: number, minutes: number | undefined, picked: Picked): Promise<PanelData> {
    const api = this.api();
    const dashboard = await this.dashboard(api, uid);
    const panel = dashboard.panels.find((p) => p.id === id);
    if (!panel || panel.kind === 'unsupported' || panel.kind === 'text') {
      throw new NotFoundError();
    }
    const range = rangeOf(minutes ?? dashboard.minutes);
    const resolved = await this.resolve(api, dashboard, range, picked);
    const { scope } = resolved;
    const queries: object[] = [];
    for (const target of panel.targets) {
      const source = sourceOf(target.datasource, resolved);
      if (!source || !METRICS.has(source.type)) {
        return { id, mappings: [], more: 0, error: t('dashboards.otherSource', { type: source?.type ?? '?' }) };
      }
      const filled = interpolate(target.expr, scope);
      // Grafana's backend fills this in for Prometheus only; Loki's own name for a fitting window is $__auto.
      const expr =
        source.type === 'loki'
          ? filled.replace(/\$(?:__rate_interval\b|\{__rate_interval\})/g, () => '$__auto')
          : filled;
      queries.push(
        metricQuery(target.refId, source, expr, range, {
          instant: target.instant || panel.kind === 'table',
          interval: target.interval ? interpolate(target.interval, scope) : undefined,
        }),
      );
    }
    const to = Date.now();
    const answer = await this.ask(() => api.query({ from: String(to - range * 60_000), to: String(to), queries }));
    const results = record(record(answer).results);
    const read = panel.targets.map((target) => ({
      target,
      series: readFrames(results[target.refId], target.refId, MAX_READ, POINTS * 10),
    }));
    const failed =
      panel.targets.map((x) => str(record(results[x.refId]).error)).find(Boolean) ??
      // Nothing under any query's name: Grafana refused the request as a whole.
      (Object.keys(results).length === 0 ? str(record(answer).message) : undefined);
    return {
      id,
      mappings: panel.mappings,
      ...(panel.kind === 'table' ? table(panel, read) : charted(panel, read, scope)),
      ...(failed ? { error: raw(failed) } : {}),
    };
  }

  private api(): GrafanaApi {
    const api = this.config.dashboards === true ? this.connect(this.kube, this.config, this.detected()) : null;
    if (!api) {
      throw new ForbiddenError({ code: 'DASHBOARDS_OFF', message: t('error.dashboardsOff') });
    }
    return api;
  }

  private allowed(uid: string): boolean {
    const only = this.config.dashboardsOnly ?? [];
    return only.length === 0 || only.includes(uid);
  }

  private async dashboard(api: GrafanaApi, uid: string): Promise<Dashboard> {
    if (!/^[\w-]{1,100}$/.test(uid)) {
      throw new BadRequestError('uid must be a dashboard uid');
    }
    if (!this.allowed(uid)) {
      throw new NotFoundError();
    }
    const dashboard = await this.cached(`d|${uid}`, async () =>
      readDashboard(await this.ask(() => api.get(`/api/dashboards/uid/${uid}`))),
    );
    if (dashboard?.uid !== uid) {
      throw new NotFoundError();
    }
    return dashboard;
  }

  /** Grafana's failure as an answer the app can show; the reason goes to the log. */
  private async ask<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (err) {
      const status = err instanceof GrafanaError ? err.status : 0;
      if (status === 404) {
        throw new NotFoundError();
      }
      this.logger.warn(`Grafana: ${logSafe(err instanceof Error ? err.message : err)}`);
      throw status === 401 || status === 403
        ? new BadGatewayError({ code: 'GRAFANA_DENIED', message: t('error.grafanaDenied') })
        : new BadGatewayError({ code: 'GRAFANA_FAILED', message: t('error.grafanaFailed') });
    }
  }

  private cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      return hit.value as Promise<T>;
    }
    const entry = { at: Date.now(), value: load() };
    this.cache.delete(key);
    this.cache.set(key, entry);
    // A failed read is tried again with the next call.
    entry.value.catch(() => {
      if (this.cache.get(key) === entry) {
        this.cache.delete(key);
      }
    });
    while (this.cache.size > CACHE_ENTRIES) {
      this.cache.delete(this.cache.keys().next().value!);
    }
    return entry.value;
  }

  private sources(api: GrafanaApi): Promise<DataSource[]> {
    // What Grafana's own page starts with: the one list of data sources a Viewer may read.
    return this.cached('sources', async () => {
      const settings = record(await this.ask(() => api.get('/api/frontend/settings')));
      return Object.entries(record(settings.datasources))
        .slice(0, 200)
        .flatMap(([key, value]): DataSource[] => {
          const uid = str(record(value).uid, 200);
          const type = str(record(value).type, 100);
          return uid && type
            ? [{ uid, type, name: key.slice(0, 200), isDefault: key === settings.defaultDatasource }]
            : [];
        });
    });
  }

  private resolve(api: GrafanaApi, dashboard: Dashboard, minutes: number, picked: Picked): Promise<Resolved> {
    // Only names the dashboard has, in its order: the same choice is the same cache entry.
    const chosen = dashboard.variables.map((v) => (Object.hasOwn(picked, v.name) ? picked[v.name] : null));
    return this.cached(`v|${dashboard.uid}|${minutes}|${JSON.stringify(chosen)}`, async () => {
      const resolved: Resolved = { scope: new Map(), variables: [], sources: await this.sources(api) };
      const byName = new Map<string, DashboardVariable>();
      let waiting = dashboard.variables.map((v, i) => ({ v, pick: chosen[i] ?? undefined }));
      while (waiting.length > 0) {
        const open = new Set(waiting.map((w) => w.v.name));
        const ready = waiting.filter(
          ({ v }) =>
            !references(`${v.query} ${v.datasource.uid ?? ''} ${v.regex}`).some((n) => n !== v.name && open.has(n)),
        );
        // Variables that need each other: in the dashboard's order, as far as that goes.
        const now = ready.length > 0 ? ready : waiting.slice(0, 1);
        const done = await Promise.all(
          now.map(async ({ v, pick }) => ({ v, ...choose(v, await this.options(api, v, resolved, minutes), pick) })),
        );
        for (const d of done) {
          resolved.scope.set(d.v.name, d.selection);
          byName.set(d.v.name, d.shown);
        }
        waiting = waiting.filter((w) => !now.includes(w));
      }
      resolved.variables = dashboard.variables
        .filter((v) => !v.hidden)
        .map((v) => byName.get(v.name)!)
        .filter((v) => v.options.length + (v.all ? 1 : 0) > 1);
      return resolved;
    });
  }

  /** The values a variable offers. One whose query fails or is of a kind not read here keeps what is stored with the dashboard. */
  private async options(
    api: GrafanaApi,
    v: Variable,
    resolved: Resolved,
    minutes: number,
  ): Promise<{ value: string; text: string }[]> {
    const plain = (values: string[]) => values.map((value) => ({ value, text: value }));
    const stored = plain(v.current.filter((c) => c !== ALL));
    switch (v.type) {
      case 'constant':
      case 'textbox':
        return v.current.length > 0 ? stored : plain([v.query]);
      case 'custom':
      case 'interval':
        return plain(customValues(v.query));
      case 'datasource': {
        const names = new Set(
          filterValues(
            resolved.sources.filter((s) => s.type === v.query).map((s) => s.name),
            interpolate(v.regex, resolved.scope),
          ),
        );
        return resolved.sources
          .filter((s) => s.type === v.query && names.has(s.name))
          .map((s) => ({ value: s.uid, text: s.name }));
      }
    }
    const source = sourceOf(v.datasource, resolved);
    const query = parseVariableQuery(v.query);
    if (source?.type !== 'prometheus' || !query) {
      return stored;
    }
    try {
      const values =
        query.kind === 'labels'
          ? await this.labelValues(api, source, query.label, query.match, resolved, minutes)
          : await this.queryResult(api, source, interpolate(query.expr, resolved.scope), minutes);
      return plain(filterValues(values, interpolate(v.regex, resolved.scope)));
    } catch (err) {
      this.logger.warn(`variable ${v.name}: ${logSafe(err instanceof Error ? err.message : err)}`);
      return stored;
    }
  }

  private async labelValues(
    api: GrafanaApi,
    source: DataSource,
    label: string,
    match: string | undefined,
    resolved: Resolved,
    minutes: number,
  ): Promise<string[]> {
    const end = Math.floor(Date.now() / 1000);
    const params = new URLSearchParams({ start: String(end - minutes * 60), end: String(end) });
    if (match) {
      params.set('match[]', interpolate(match, resolved.scope));
    }
    const answer = record(
      await api.get(
        `/api/datasources/uid/${encodeURIComponent(source.uid)}/resources/api/v1/label/${label}/values?${params}`,
      ),
    );
    return list(answer.data, MAX_OPTIONS * 10)
      .map((x) => str(x))
      .filter((x): x is string => Boolean(x))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  }

  /** `query_result(expr)`: each series as `metric{label="value"} 1 1700000000000`, for the variable's regex to pick from. */
  private async queryResult(api: GrafanaApi, source: DataSource, expr: string, minutes: number): Promise<string[]> {
    const to = Date.now();
    const answer = await api.query({
      from: String(to - minutes * 60_000),
      to: String(to),
      queries: [metricQuery('A', source, expr, minutes, { instant: true })],
    });
    return readFrames(record(record(answer).results).A, 'A', MAX_READ, 1).map((s) => {
      const { __name__: name = '', ...labels } = s.labels;
      const inner = Object.entries(labels)
        .map(([k, v]) => `${k}="${v}"`)
        .join(',');
      const [time, value] = s.points[0] ?? [0, null];
      return `${name}{${inner}} ${value} ${time}`;
    });
  }
}

/** The offered range closest to what was asked for (a dashboard's own default may be any). */
function rangeOf(minutes: number): number {
  return RANGES.reduce((best, r) => (Math.abs(r - minutes) < Math.abs(best - minutes) ? r : best), RANGES[0] as number);
}

function metricQuery(
  refId: string,
  source: DataSource,
  expr: string,
  minutes: number,
  o: { instant: boolean; interval?: string },
): object {
  return {
    refId,
    datasource: { uid: source.uid, type: source.type },
    expr,
    instant: o.instant,
    range: !o.instant,
    // Loki's name for the same choice; Prometheus ignores it.
    queryType: o.instant ? 'instant' : 'range',
    format: 'time_series',
    intervalMs: Math.max(1000, Math.round((minutes * 60_000) / POINTS)),
    maxDataPoints: POINTS,
    ...(o.interval ? { interval: o.interval } : {}),
  };
}

/** A data source by uid, name or variable; none named is Grafana's default one. */
function sourceOf(ref: DataSourceRef, { sources, scope }: Pick<Resolved, 'sources' | 'scope'>): DataSource | undefined {
  // `interpolate` would escape the uid for a query; here it is needed as it is.
  const variable = /^(?:\$(\w+)|\$\{(\w+)\}|\[\[(\w+)\]\])$/.exec(ref.uid ?? '');
  const uid = variable ? scope.get(variable[1] ?? variable[2] ?? variable[3]!)?.values[0] : ref.uid;
  if (uid && uid !== 'default') {
    return sources.find((s) => s.uid === uid) ?? sources.find((s) => s.name === uid);
  }
  const fallback = sources.find((s) => s.isDefault);
  return !ref.type || fallback?.type === ref.type ? fallback : sources.find((s) => s.type === ref.type);
}

/** The picked value when it is on offer, else the one stored with the dashboard, else the first. */
function choose(
  v: Variable,
  options: { value: string; text: string }[],
  pick: string | undefined,
): { selection: Selection; shown: DashboardVariable } {
  const offered = (value: string) => options.find((o) => o.value === value || o.text === value)?.value;
  const stored = v.current.map(offered).filter((x): x is string => x !== undefined);
  const picked = pick === undefined ? undefined : offered(pick);
  const all = v.includeAll && (pick === ALL || (!picked && (v.current.includes(ALL) || stored.length === 0)));
  const values = all
    ? options.map((o) => o.value)
    : picked
      ? [picked]
      : stored.length > 0
        ? stored
        : options.slice(0, 1).map((o) => o.value);
  const regex = v.multi || v.includeAll;
  return {
    selection:
      all && (v.allValue || values.length === 0) ? { values: [v.allValue ?? '.*'], raw: true } : { values, regex },
    shown: { name: v.name, label: v.label, options, current: all ? [ALL] : values, all: v.includeAll },
  };
}

type Read = { target: Target; series: FrameSeries[] }[];

/** Time series, or each reduced to one value. */
function charted(
  panel: Panel,
  read: Read,
  scope: Map<string, Selection>,
): Pick<PanelData, 'series' | 'values' | 'more'> {
  const everything = read.flatMap((r) => r.series);
  const named = read
    .flatMap(({ target, series }) =>
      series.map((s) => {
        const legend =
          target.legend === '' || target.legend === '__auto' ? target.legend : interpolate(target.legend, scope);
        const own = seriesName(s, legend, everything);
        const options = optionsFor(panel, own, s.refId);
        // A fixed display name only names a single series; Grafana's `${__field.…}` templates are not read.
        const fixed = options.displayName && !options.displayName.includes('$') ? options.displayName : undefined;
        return {
          s,
          options,
          name: (everything.length === 1 || fixed !== panel.defaults.displayName ? fixed : undefined) ?? own,
        };
      }),
    )
    .filter((n) => !n.options.hidden);
  if (panel.kind === 'series') {
    return {
      series: named.slice(0, MAX_SERIES).map(({ s, options, name }) => ({ name, points: s.points, ...shown(options) })),
      ...(panel.stacked ? { stacked: true } : {}),
      more: Math.max(0, named.length - MAX_SERIES),
    };
  }
  return {
    values: named.slice(0, MAX_VALUES).map(({ s, options, name }) => {
      const value = reduce(s.points, panel.calc);
      const tone = thresholdTone(value, options);
      return {
        name,
        value,
        ...shown(options),
        ...(tone ? { tone } : {}),
        ...(options.min !== undefined ? { min: options.min } : {}),
        ...(options.max !== undefined ? { max: options.max } : {}),
      };
    }),
    more: Math.max(0, named.length - MAX_VALUES),
  };
}

/** One row per label set, one value column per query: what Grafana makes of instant queries with "merge". */
function table(panel: Panel, read: Read): Pick<PanelData, 'table' | 'more'> {
  const single = read.length === 1;
  const labels = new Set<string>();
  const rows = new Map<string, { labels: Record<string, string>; values: Record<string, number | null> }>();
  for (const { target, series } of read) {
    for (const s of series) {
      const { __name__: _, ...own } = s.labels;
      const key = JSON.stringify(Object.entries(own).sort(([a], [b]) => a.localeCompare(b)));
      const row = rows.get(key) ?? { labels: own, values: {} };
      Object.keys(own).forEach((l) => labels.add(l));
      row.values[target.refId] = s.points[s.points.length - 1]?.[1] ?? null;
      rows.set(key, row);
    }
  }
  const columns = [
    ...[...labels].sort().map((l) => ({ key: l, label: l as string | undefined, refId: '' })),
    ...read.map(({ target }) => ({
      key: single ? 'Value' : `Value #${target.refId}`,
      label: undefined as string | undefined,
      refId: target.refId,
    })),
  ]
    .map((c) => {
      const renamed = panel.organize.rename[c.key] ?? c.key;
      // Overrides name a column as it is shown, or as the data source called it.
      const options = {
        ...(c.label ? {} : panel.defaults),
        ...matching(panel, c.key, c.refId),
        ...matching(panel, renamed, c.refId),
      };
      return { ...c, name: options.displayName ?? renamed, options };
    })
    .filter((c) => !panel.organize.exclude.has(c.key) && !c.options.hidden)
    .sort((a, b) => (panel.organize.order[a.key] ?? 1000) - (panel.organize.order[b.key] ?? 1000))
    .slice(0, 20);
  const cells = [...rows.values()].map((r) =>
    columns.map((c) => (c.label ? (r.labels[c.label] ?? null) : (r.values[c.refId] ?? null))),
  );
  const by = columns.findIndex((c) => c.name === panel.sortBy?.name);
  if (by >= 0) {
    const direction = panel.sortBy?.desc ? -1 : 1;
    cells.sort((x, y) => direction * compare(x[by] ?? null, y[by] ?? null));
  }
  return {
    table: {
      columns: columns.map((c) => ({ name: c.name, ...shown(c.options) })),
      rows: cells.slice(0, MAX_ROWS),
    },
    more: Math.max(0, rows.size - MAX_ROWS),
  };
}

const matching = (panel: Panel, name: string, refId: string): FieldOptions =>
  optionsFor({ ...panel, defaults: {} }, name, refId);

/** Numbers by size, text naturally ("v9" before "v10"), nothing first. */
function compare(a: string | number | null, b: string | number | null): number {
  if (a === null || b === null) {
    return Number(a !== null) - Number(b !== null);
  }
  return typeof a === 'number' && typeof b === 'number'
    ? a - b
    : String(a).localeCompare(String(b), 'en', { numeric: true });
}
