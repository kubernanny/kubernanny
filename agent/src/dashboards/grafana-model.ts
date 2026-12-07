/**
 * Grafana's dashboard JSON, read into what the app can draw. Pure functions:
 * the dashboard, its variables and the data frames come from an HTTP service,
 * so every field goes through `modules/untrusted.ts` and every list is cut.
 */
import { createContext, Script } from 'node:vm';

import { list, num, record, str } from '../modules/untrusted';

/** Panels one dashboard shows; node-exporter-full has about 130. */
const MAX_PANELS = 200;
const MAX_TARGETS = 12;
const MAX_VARIABLES = 30;
/** Values one variable offers; more are cut (a pod variable of a large cluster). */
export const MAX_OPTIONS = 500;
const MAX_EXPR = 20_000;

export type PanelKind = 'series' | 'values' | 'table' | 'text' | 'unsupported';
/** Why a panel is only shown in Grafana. */
export type Unsupported = 'type' | 'datasource' | 'transform';

export interface DataSourceRef {
  uid?: string;
  type?: string;
}

export interface Target {
  refId: string;
  expr: string;
  legend: string;
  instant: boolean;
  interval?: string;
  datasource: DataSourceRef;
}

/** How values are shown: Grafana's unit id, decimals, bounds and name. */
export interface FieldOptions {
  unit?: string;
  decimals?: number;
  min?: number;
  max?: number;
  displayName?: string;
  hidden?: boolean;
  thresholds?: Thresholds;
}

/** Grafana's threshold colours as the app's tones; blue and the like say nothing about good or bad. */
export type Tone = 'ok' | 'warning' | 'critical';

export interface Thresholds {
  percent: boolean;
  /** Ascending; the first step has no lower bound. */
  steps: { from: number; tone?: Tone }[];
}

export interface ValueMapping {
  value?: string;
  from?: number;
  to?: number;
  text: string;
}

export interface Panel {
  id: number;
  title: string;
  kind: PanelKind;
  reason?: Unsupported;
  /** Width in Grafana's 24 columns. */
  width: number;
  /** Title of the row the panel is in. */
  row?: string;
  text?: string;
  targets: Target[];
  calc: string;
  stacked: boolean;
  sortBy?: { name: string; desc: boolean };
  defaults: FieldOptions;
  mappings: ValueMapping[];
  overrides: { matches: (name: string, refId: string) => boolean; options: FieldOptions }[];
  organize: { exclude: Set<string>; rename: Record<string, string>; order: Record<string, number> };
}

export interface Variable {
  name: string;
  label: string;
  type: 'query' | 'custom' | 'interval' | 'datasource' | 'constant' | 'textbox';
  hidden: boolean;
  query: string;
  regex: string;
  includeAll: boolean;
  multi: boolean;
  allValue?: string;
  datasource: DataSourceRef;
  current: string[];
}

export interface Dashboard {
  uid: string;
  title: string;
  panels: Panel[];
  variables: Variable[];
  minutes: number;
}

/** Grafana's stored value for "All". */
export const ALL = '$__all';

const SERIES = new Set(['timeseries', 'graph']);
const VALUES = new Set(['stat', 'singlestat', 'gauge', 'bargauge', 'piechart', 'grafana-piechart-panel']);
const TABLES = new Set(['table', 'table-old']);
/** Transformations a table does anyway (one row per label set) or that `organize` covers. */
const TABLE_TRANSFORMS = new Set(['merge', 'organize', 'joinByField', 'seriesToColumns']);

/** Calculations `reduce` knows; a panel with another one is shown in Grafana only. */
const CALCS = new Set(
  'last lastNotNull current first firstNotNull mean avg sum total max min range diff count'.split(' '),
);

function dataSource(value: unknown): DataSourceRef {
  // Before Grafana 8.3 a data source was its name, null the default one.
  if (typeof value === 'string') {
    return { uid: str(value, 200) };
  }
  const r = record(value);
  return { uid: str(r.uid, 200), type: str(r.type, 100) };
}

/** How long one match may take; a sane pattern needs microseconds. */
const REGEX_MS = 20;
/** How long all matches together may take per minute, whatever number of patterns and dashboards they come from. */
const REGEX_BUDGET_MS = 2000;
const MATCH = new Script('re.exec(text)');
/** One context for every pattern: each costs memory, and a dashboard may hold thousands of patterns. */
const matching = createContext({ re: /x/, text: '' }) as { re: RegExp; text: string };
const spent = { since: 0, ms: 0 };
/** Patterns that ran out of time, however often they are written; not tried again. */
const stuck = new Set<string>();

/**
 * A regular expression from a dashboard, matched with a time limit: some
 * patterns take forever on a short text, and no look at a pattern finds them
 * all. Past the limit or the minute's budget nothing matches.
 */
export class DashboardRegex {
  constructor(private readonly re: RegExp) {}

  exec(text: string): RegExpExecArray | null {
    const started = performance.now();
    if (started - spent.since > 60_000) {
      spent.since = started;
      spent.ms = 0;
    }
    const key = String(this.re);
    if (spent.ms >= REGEX_BUDGET_MS || stuck.has(key)) {
      return null;
    }
    matching.re = this.re;
    matching.text = text.slice(0, 300);
    try {
      return MATCH.runInContext(matching, { timeout: REGEX_MS }) as RegExpExecArray | null;
    } catch {
      if (stuck.size >= 1000) {
        stuck.clear();
      }
      stuck.add(key);
      return null;
    } finally {
      spent.ms += performance.now() - started;
    }
  }
}

/** A regular expression as a dashboard writes it (`/…/i` or bare); null when it is none. */
export function dashboardRegex(raw: string): DashboardRegex | null {
  const m = /^\/(.*)\/([gimsuy]*)$/s.exec(raw);
  const source = m ? m[1]! : raw;
  if (!source || source.length > 300) {
    return null;
  }
  try {
    return new DashboardRegex(new RegExp(source, (m?.[2] ?? '').replace(/[gy]/g, '')));
  } catch {
    return null;
  }
}

function fieldOptions(value: unknown): FieldOptions {
  const v = record(value);
  const out: FieldOptions = {};
  const unit = str(v.unit, 60);
  const decimals = num(v.decimals);
  const min = num(v.min);
  const max = num(v.max);
  const displayName = str(v.displayName, 200);
  const steps = list(record(v.thresholds).steps, 20).map(record);
  if (unit) out.unit = unit;
  if (decimals !== undefined && decimals >= 0 && decimals <= 10) out.decimals = Math.round(decimals);
  if (min !== undefined) out.min = min;
  if (max !== undefined) out.max = max;
  if (displayName) out.displayName = displayName;
  if (steps.length > 0) {
    out.thresholds = {
      percent: record(v.thresholds).mode === 'percentage',
      steps: steps.map((s) => ({ from: num(s.value) ?? -Infinity, tone: toneOf(str(s.color, 40)) })),
    };
  }
  return out;
}

function toneOf(color = ''): Tone | undefined {
  const name = /^(?:super-|semi-|dark-|light-)*(green|yellow|orange|red)$/.exec(color)?.[1];
  return name === 'green' ? 'ok' : name === 'red' ? 'critical' : name ? 'warning' : undefined;
}

/** The tone of the highest threshold the value reaches. */
export function thresholdTone(value: number | null, o: FieldOptions): Tone | undefined {
  if (value === null || !o.thresholds) {
    return undefined;
  }
  const min = o.min ?? 0;
  const max = o.max ?? (o.unit === 'percentunit' ? 1 : 100);
  const v = o.thresholds.percent ? ((value - min) / (max - min || 1)) * 100 : value;
  return o.thresholds.steps.filter((s) => v >= s.from).at(-1)?.tone;
}

function mappings(value: unknown): ValueMapping[] {
  const out: ValueMapping[] = [];
  for (const m of list(value, 30).map(record)) {
    const options = record(m.options);
    if (m.type === 'value') {
      for (const [key, result] of Object.entries(options).slice(0, 50)) {
        const text = str(record(result).text, 100);
        if (text) out.push({ value: key.slice(0, 100), text });
      }
    } else if (m.type === 'range') {
      const text = str(record(options.result).text, 100);
      if (text) out.push({ from: num(options.from), to: num(options.to), text });
    }
  }
  return out.slice(0, 100);
}

function overrides(value: unknown): Panel['overrides'] {
  return list(value, 50)
    .map(record)
    .flatMap((o) => {
      const matcher = record(o.matcher);
      const wanted = str(matcher.options, 300) ?? '';
      const properties: Record<string, unknown> = {};
      let hidden = false;
      for (const p of list(o.properties, 30).map(record)) {
        const id = str(p.id, 60);
        if (id === 'custom.hidden' || id === 'custom.hideFrom.viz') {
          hidden ||= p.value === true;
        } else if (id === 'custom.hideFrom') {
          hidden ||= record(p.value).viz === true;
        } else if (id) {
          properties[id] = p.value;
        }
      }
      const options = { ...fieldOptions(properties), ...(hidden ? { hidden } : {}) };
      const re = matcher.id === 'byRegexp' ? dashboardRegex(wanted) : null;
      const matches =
        matcher.id === 'byName'
          ? (name: string) => name === wanted
          : matcher.id === 'byFrameRefID'
            ? (_: string, refId: string) => refId === wanted
            : re
              ? (name: string) => re.exec(name) !== null
              : null;
      return matches ? [{ matches, options }] : [];
    });
}

function readPanel(p: Record<string, unknown>, row: string | undefined): Panel | null {
  const id = num(p.id);
  const type = str(p.type, 60) ?? '';
  if (id === undefined) {
    return null;
  }
  const fieldConfig = record(p.fieldConfig);
  const options = record(p.options);
  const defaults = record(fieldConfig.defaults);
  const own = dataSource(p.datasource);
  const targets = list(p.targets, MAX_TARGETS)
    .map(record)
    .filter((t) => t.hide !== true)
    .map((t, i): Target => {
      const target = dataSource(t.datasource);
      return {
        refId: str(t.refId, 20) ?? String.fromCharCode(65 + i),
        expr: typeof t.expr === 'string' && t.expr.length <= MAX_EXPR ? t.expr : '',
        legend: str(t.legendFormat) ?? '',
        instant: (t.instant === true && t.range !== true) || t.queryType === 'instant',
        interval: str(t.interval, 60) || str(p.interval, 60) || undefined,
        datasource: target.uid || target.type ? target : own,
      };
    });
  const transforms = list(p.transformations, 20)
    .map(record)
    .filter((t) => t.disabled !== true);
  const organize = transforms.filter((t) => t.id === 'organize').map((t) => record(t.options));
  const calc = str(list(record(options.reduceOptions).calcs, 1)[0], 40) ?? str(p.valueName, 40) ?? 'lastNotNull';
  let kind: PanelKind = SERIES.has(type)
    ? 'series'
    : VALUES.has(type)
      ? 'values'
      : TABLES.has(type)
        ? 'table'
        : type === 'text'
          ? 'text'
          : 'unsupported';
  let reason: Unsupported | undefined = kind === 'unsupported' ? 'type' : undefined;
  // A transformation this code does not do would leave other numbers than Grafana shows: no panel rather than a wrong one.
  if (reason === undefined && kind !== 'text') {
    if (transforms.some((t) => !(kind === 'table' && TABLE_TRANSFORMS.has(String(t.id))))) {
      kind = 'unsupported';
      reason = 'transform';
    } else if (kind === 'values' && !CALCS.has(calc)) {
      kind = 'unsupported';
      reason = 'transform';
    } else if (targets.length === 0 || targets.some((t) => !t.expr)) {
      kind = 'unsupported';
      reason = 'datasource';
    }
  }
  const sort = record(list(options.sortBy, 1)[0]);
  // The old graph and singlestat panels keep their unit elsewhere.
  const oldUnit = str(record(list(p.yaxes, 2)[0]).format, 60) ?? str(p.format, 60);
  const content = options.content ?? p.content;
  return {
    id,
    title: str(p.title, 200) ?? '',
    kind,
    ...(reason ? { reason } : {}),
    width: Math.min(24, Math.max(1, num(record(p.gridPos).w) ?? 24)),
    ...(row ? { row } : {}),
    ...(kind === 'text' ? { text: plainText(typeof content === 'string' ? content : '') } : {}),
    targets,
    calc,
    // Older graph panels say it with `stack`.
    stacked: ['normal', 'percent'].includes(String(record(record(defaults.custom).stacking).mode)) || p.stack === true,
    ...(sort.displayName ? { sortBy: { name: String(sort.displayName), desc: sort.desc === true } } : {}),
    defaults: { ...(oldUnit ? { unit: oldUnit } : {}), ...fieldOptions(defaults) },
    mappings: mappings(defaults.mappings),
    overrides: overrides(fieldConfig.overrides),
    organize: {
      exclude: new Set(
        organize.flatMap((o) =>
          Object.entries(record(o.excludeByName))
            .filter(([, v]) => v === true)
            .map(([k]) => k),
        ),
      ),
      rename: Object.fromEntries(
        organize.flatMap((o) =>
          Object.entries(record(o.renameByName)).flatMap(([k, v]) => {
            const name = str(v, 100);
            return name ? [[k, name] as const] : [];
          }),
        ),
      ),
      order: Object.fromEntries(
        organize.flatMap((o) =>
          Object.entries(record(o.indexByName)).flatMap(([k, v]) => {
            const index = num(v);
            return index === undefined ? [] : [[k, index] as const];
          }),
        ),
      ),
    },
  };
}

/** Markdown or HTML of a text panel as plain text: the app never renders markup from a dashboard. */
function plainText(content: string): string {
  return content
    .slice(0, 4000)
    .replace(/<[^>]*>/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1000);
}

const VARIABLE_TYPES = new Set(['query', 'custom', 'interval', 'datasource', 'constant', 'textbox']);

function readVariable(v: Record<string, unknown>): Variable | null {
  const name = str(v.name, 60);
  const type = str(v.type, 20) ?? '';
  if (!name || !/^\w+$/.test(name) || !VARIABLE_TYPES.has(type)) {
    return null;
  }
  const q = v.query;
  const query = typeof q === 'string' ? q : (record(q).query ?? v.definition);
  const value = record(v.current).value;
  const current = (Array.isArray(value) ? value : [value])
    .slice(0, MAX_OPTIONS)
    .map((x) => str(x))
    .filter((x): x is string => x !== undefined && x !== '');
  return {
    name,
    label: str(v.label, 100) || name,
    type: type as Variable['type'],
    hidden: num(v.hide) === 2 || type === 'constant',
    query: typeof query === 'string' ? query.slice(0, MAX_EXPR) : '',
    regex: typeof v.regex === 'string' ? v.regex : '',
    includeAll: v.includeAll === true,
    multi: v.multi === true,
    allValue: str(v.allValue) || undefined,
    datasource: dataSource(v.datasource),
    current,
  };
}

/** Grafana's default range of the dashboard ("now-6h") in minutes; 60 when it is not a simple one. */
function defaultMinutes(time: unknown): number {
  const m = /^now-(\d{1,4})([mhd])$/.exec(str(record(time).from, 20) ?? '');
  return m ? Number(m[1]) * { m: 1, h: 60, d: 1440 }[m[2] as 'm' | 'h' | 'd'] : 60;
}

export function readDashboard(answer: unknown): Dashboard | null {
  const d = record(record(answer).dashboard);
  const uid = str(d.uid, 100);
  if (!uid) {
    return null;
  }
  const at = (p: Record<string, unknown>) => {
    const g = record(p.gridPos);
    return (num(g.y) ?? 0) * 100 + (num(g.x) ?? 0);
  };
  const panels: Panel[] = [];
  const add = (p: Record<string, unknown>, row?: string) => {
    const panel = panels.length < MAX_PANELS ? readPanel(p, row) : null;
    if (panel) {
      panels.push(panel);
    }
  };
  // A collapsed row keeps its panels inside itself; an open one is only a heading for what follows.
  let row: string | undefined;
  for (const p of list(d.panels, 1000)
    .map(record)
    .sort((a, b) => at(a) - at(b))) {
    if (p.type === 'row') {
      row = str(p.title, 200) || undefined;
      for (const inner of list(p.panels, MAX_PANELS)
        .map(record)
        .sort((a, b) => at(a) - at(b))) {
        add(inner, row);
      }
    } else {
      add(p, row);
    }
  }
  return {
    uid,
    title: str(d.title, 200) ?? uid,
    panels,
    variables: list(record(d.templating).list, MAX_VARIABLES)
      .map((v) => readVariable(record(v)))
      .filter((v): v is Variable => v !== null),
    minutes: defaultMinutes(d.time),
  };
}

// ---- variables ----

/** The values a variable has right now: what goes into the queries. */
export interface Selection {
  values: string[];
  /** Goes into the query as it is (a custom "all" value). */
  raw?: boolean;
  /** Multi-value or "All" variables are inserted as a regular expression. */
  regex?: boolean;
}

export type Scope = ReadonlyMap<string, Selection>;

const REFERENCE = /\$(\w+)|\$\{(\w+)(?:\.[^:}]+)?(?::([^}]*))?\}|\[\[(\w+)(?::(\w+))?\]\]/g;

/** Names of the variables a query uses. */
export function references(text: string): string[] {
  return [...text.matchAll(REFERENCE)].map((m) => m[1] ?? m[2] ?? m[4]!);
}

/** Escaped for a regular expression inside a quoted PromQL string, like Grafana's Prometheus data source does. */
const regexEscape = (v: string) =>
  v.replace(/\\/g, '\\\\\\\\').replace(/[$^*{}[\]'"+?.()|]/g, (c) => (c === '"' ? '\\"' : `\\\\${c}`));
const stringEscape = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

/**
 * Puts the variables' values into a query. `$__interval`, `$__rate_interval`
 * and `$__range` stay: Grafana's backend fills them in.
 */
export function interpolate(text: string, scope: Scope): string {
  return text.replace(
    REFERENCE,
    (whole, plain?: string, braced?: string, f1?: string, square?: string, f2?: string) => {
      const s = scope.get(plain ?? braced ?? square ?? '');
      if (!s) {
        return whole;
      }
      const format = f1 ?? f2;
      if (s.raw || format === 'raw') {
        return s.values.join(',');
      }
      switch (format) {
        case 'pipe':
          return s.values.map(stringEscape).join('|');
        case 'csv':
          return s.values.map(stringEscape).join(',');
      }
      if (s.regex || format === 'regex') {
        const escaped = s.values.map(regexEscape);
        return escaped.length === 1 ? escaped[0]! : `(${escaped.join('|')})`;
      }
      return s.values.map(stringEscape).join(',');
    },
  );
}

/** `label_values(metric, label)`, `label_values(label)` or `query_result(expr)`; null for anything else. */
export function parseVariableQuery(
  query: string,
): { kind: 'labels'; label: string; match?: string } | { kind: 'result'; expr: string } | null {
  const q = query.trim();
  if (q.length > 2000) {
    return null;
  }
  const labels = /^label_values\((?:(.+),)?\s*([a-zA-Z_]\w*)\s*\)$/s.exec(q);
  if (labels) {
    return { kind: 'labels', label: labels[2]!, ...(labels[1] ? { match: labels[1].trim() } : {}) };
  }
  const result = /^query_result\((.+)\)$/s.exec(q);
  return result ? { kind: 'result', expr: result[1]! } : null;
}

/** The variable's regex: keeps what matches, and the (first or `value`) group when it has one. */
export function filterValues(values: string[], regex: string): string[] {
  const re = regex ? dashboardRegex(regex) : null;
  if (regex && !re) {
    return [];
  }
  const out = new Set<string>();
  for (const v of values) {
    const m = re ? re.exec(v) : null;
    if (re && !m) {
      continue;
    }
    const picked = m?.groups?.value ?? m?.[1] ?? v;
    if (picked) {
      out.add(picked);
    }
    if (out.size >= MAX_OPTIONS) {
      break;
    }
  }
  return [...out];
}

/** "a,b" or "text : value, …" of a custom or interval variable. */
export function customValues(query: string): string[] {
  return query
    .split(/(?<!\\),/)
    .map((v) => v.replace(/\\,/g, ',').trim())
    .map((v) => /^.+\s:\s(.+)$/s.exec(v)?.[1]?.trim() ?? v)
    .filter(Boolean)
    .slice(0, MAX_OPTIONS);
}

// ---- data ----

export interface FrameSeries {
  refId: string;
  labels: Record<string, string>;
  points: [number, number | null][];
}

/** One target's frames of an /api/ds/query answer: each number field is a series with its labels. */
export function readFrames(result: unknown, refId: string, maxSeries: number, maxPoints: number): FrameSeries[] {
  const out: FrameSeries[] = [];
  for (const frame of list(record(result).frames, maxSeries).map(record)) {
    const fields = list(record(frame.schema).fields, 100).map(record);
    const values = list(record(frame.data).values, 100);
    const time = fields.findIndex((f) => f.type === 'time');
    if (time < 0) {
      continue;
    }
    const times = list(values[time], maxPoints);
    for (const [i, field] of fields.entries()) {
      if (field.type !== 'number' || out.length >= maxSeries) {
        continue;
      }
      const column = list(values[i], maxPoints);
      const labels: Record<string, string> = {};
      for (const [k, v] of Object.entries(record(field.labels)).slice(0, 64)) {
        const s = str(v);
        if (s !== undefined) labels[k.slice(0, 100)] = s;
      }
      out.push({
        refId,
        labels,
        points: times.flatMap((t, j): [number, number | null][] => {
          const ms = num(t);
          return ms === undefined ? [] : [[ms, num(column[j]) ?? null]];
        }),
      });
    }
  }
  return out;
}

/** The legend of a series: its format with the labels filled in, else the labels that tell it from the others. */
export function seriesName(s: FrameSeries, legend: string, all: FrameSeries[]): string {
  if (legend && legend !== '__auto') {
    return legend.replace(/\{\{\s*(.+?)\s*\}\}/g, (_, label: string) => s.labels[label] ?? '').trim() || '-';
  }
  const { __name__: metric = '', ...labels } = s.labels;
  const differing = Object.entries(labels).filter(([k, v]) => all.some((o) => o !== s && o.labels[k] !== v));
  const shown = differing.length > 0 ? differing : Object.entries(labels);
  if (shown.length === 1) {
    return shown[0]![1];
  }
  return shown.length > 0 ? shown.map(([k, v]) => `${k}=${v}`).join(', ') : metric;
}

/** Grafana's reducers of stat, gauge and bar panels; null for one this code does not know. */
export function reduce(points: [number, number | null][], calc: string): number | null {
  const all = points.map((p) => p[1]);
  const values = all.filter((v): v is number => v !== null);
  if (calc === 'count') {
    return all.length;
  }
  if (values.length === 0) {
    return null;
  }
  switch (calc) {
    case 'last':
      return all[all.length - 1] ?? null;
    case 'lastNotNull':
    case 'current':
      return values[values.length - 1]!;
    case 'first':
      return all[0] ?? null;
    case 'firstNotNull':
      return values[0]!;
    case 'mean':
    case 'avg':
      return values.reduce((a, b) => a + b, 0) / values.length;
    case 'sum':
    case 'total':
      return values.reduce((a, b) => a + b, 0);
    case 'max':
      return values.reduce((a, b) => Math.max(a, b));
    case 'min':
      return values.reduce((a, b) => Math.min(a, b));
    case 'range':
      return values.reduce((a, b) => Math.max(a, b)) - values.reduce((a, b) => Math.min(a, b));
    case 'diff':
      return values[values.length - 1]! - values[0]!;
    default:
      return null;
  }
}

/** Defaults and every matching override for one series or column. */
export function optionsFor(panel: Panel, name: string, refId: string): FieldOptions {
  return panel.overrides.reduce((o, override) => (override.matches(name, refId) ? { ...o, ...override.options } : o), {
    ...panel.defaults,
  } as FieldOptions);
}
