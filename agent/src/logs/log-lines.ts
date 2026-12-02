/**
 * Log lines as the app shows them, from Loki or from the kubelet: one shape,
 * pure functions, no I/O. Everything that comes in here is untrusted text
 * (a pod writes what it likes), so it is cut to size and never interpreted.
 */

export type LogLevel = 'error' | 'warn' | 'info' | 'debug' | 'plain';

export interface LogLine {
  /** ISO time with milliseconds. */
  time: string;
  pod: string;
  container?: string;
  level: LogLevel;
  text: string;
}

export interface LogPage {
  source: 'loki' | 'kubernetes';
  lines: LogLine[];
  /** There are older lines: ask again with `before` set to the oldest line's time. */
  more: boolean;
  from: string;
  to: string;
}

export const MAX_LINE_CHARS = 4000;
export const PAGE_LINES = 200;
/** Search windows the app offers, in minutes. */
export const WINDOWS = [15, 60, 360, 1440] as const;

const LEVEL_WORDS: [LogLevel, RegExp][] = [
  ['error', /\b(error|err|fatal|panic|critical|crit|exception|failed)\b/i],
  ['warn', /\b(warn|warning)\b/i],
  ['debug', /\b(debug|trace)\b/i],
  ['info', /\b(info|notice)\b/i],
];

/**
 * The level of a line: a JSON line's `level`/`severity`/`lvl` field (pino's
 * numbers too), else the first level word in a logfmt `level=` pair or the text.
 */
export function levelOf(text: string): LogLevel {
  const t = text.trim();
  if (t.startsWith('{')) {
    try {
      const o = JSON.parse(t) as Record<string, unknown>;
      const v = o.level ?? o.severity ?? o.lvl ?? o.log_level;
      if (typeof v === 'number') {
        return v >= 50 ? 'error' : v >= 40 ? 'warn' : v >= 30 ? 'info' : 'debug';
      }
      if (typeof v === 'string') {
        return wordLevel(v) ?? 'plain';
      }
    } catch {
      // not JSON after all
    }
  }
  const kv = /\b(?:level|lvl|severity)=["']?(\w+)/i.exec(t);
  if (kv) {
    return wordLevel(kv[1]!) ?? 'plain';
  }
  return wordLevel(t) ?? 'plain';
}

function wordLevel(text: string): LogLevel | undefined {
  return LEVEL_WORDS.find(([, re]) => re.test(text))?.[0];
}

/** `error` shows errors only; `warn` warnings and errors; anything else every line. */
export function levelMatches(level: LogLevel, wanted: string | undefined): boolean {
  if (wanted === 'error') {
    return level === 'error';
  }
  if (wanted === 'warn') {
    return level === 'error' || level === 'warn';
  }
  return true;
}

/** Case-insensitive plain text search; empty matches everything. */
export function textMatches(text: string, q: string | undefined): boolean {
  return !q || text.toLowerCase().includes(q.toLowerCase());
}

export function cut(text: string): string {
  return text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text;
}

/**
 * The kubelet's `timestamps=true` lines ("2026-12-02T18:18:38.979212345Z
 * message") of one container, newest first, with the time as ISO ms.
 */
export function parseKubeletLog(text: string, pod: string, container?: string): LogLine[] {
  const out: LogLine[] = [];
  for (const line of text.split('\n')) {
    const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s(.*)$/.exec(line);
    if (!m) {
      continue;
    }
    const ms = Date.parse(m[1]!);
    if (!Number.isFinite(ms)) {
      continue;
    }
    const body = cut(m[2]!);
    out.push({
      time: new Date(ms).toISOString(),
      pod,
      ...(container ? { container } : {}),
      level: levelOf(body),
      text: body,
    });
  }
  return out.reverse();
}

/** Loki's query_range answer for streams: `{ data: { result: [{ stream, values: [[ns, line], …] }] } }`. */
export function parseLoki(body: unknown, podLabel = 'pod', containerLabel = 'container'): LogLine[] {
  const result = (body as { data?: { result?: unknown } } | null)?.data?.result;
  if (!Array.isArray(result)) {
    return [];
  }
  const out: LogLine[] = [];
  for (const stream of result.slice(0, 500) as { stream?: Record<string, unknown>; values?: unknown }[]) {
    const labels = stream?.stream ?? {};
    const pod = typeof labels[podLabel] === 'string' ? (labels[podLabel] as string).slice(0, 253) : '';
    const container =
      typeof labels[containerLabel] === 'string' ? (labels[containerLabel] as string).slice(0, 253) : undefined;
    for (const v of (Array.isArray(stream?.values) ? stream.values : []).slice(0, 5000) as unknown[]) {
      if (!Array.isArray(v) || typeof v[0] !== 'string' || typeof v[1] !== 'string') {
        continue;
      }
      const ms = Number(BigInt(/^\d{1,20}$/.test(v[0]) ? v[0] : '0') / 1_000_000n);
      if (!ms) {
        continue;
      }
      const text = cut(v[1]);
      out.push({
        time: new Date(ms).toISOString(),
        pod,
        ...(container ? { container } : {}),
        level: levelOf(text),
        text,
      });
    }
  }
  return out.sort((a, b) => b.time.localeCompare(a.time));
}

/** A LogQL string literal. */
function logqlString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Regex-quotes a pod name for `pod=~"a|b"`. */
function reQuote(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The LogQL query for these pods: a label selector on namespace and pod,
 * plus a case-insensitive line filter for the search text. The level is
 * filtered in the agent (levelOf), so lines in any format count the same as
 * without Loki.
 */
export function logql(
  namespace: string,
  pods: string[],
  q?: string,
  labels = { namespace: 'namespace', pod: 'pod' },
): string {
  const sel = `{${labels.namespace}=${logqlString(namespace)}, ${labels.pod}=~${logqlString(pods.map(reQuote).join('|'))}}`;
  return q ? `${sel} |~ ${logqlString(`(?i)${reQuote(q)}`)}` : sel;
}

/** One page: filter, newest first, at most PAGE_LINES, and whether there is more. */
export function page(lines: LogLine[], opts: { q?: string; level?: string }): { lines: LogLine[]; more: boolean } {
  const kept = lines.filter((l) => textMatches(l.text, opts.q) && levelMatches(l.level, opts.level));
  return { lines: kept.slice(0, PAGE_LINES), more: kept.length > PAGE_LINES };
}
