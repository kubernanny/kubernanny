const DAY_MS = 86_400_000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MACROS: Record<string, number> = {
  '@hourly': 1,
  '@daily': 1,
  '@midnight': 1,
  '@weekly': 7,
  '@monthly': 31,
  '@yearly': 366,
  '@annually': 366,
};

/** The values one cron field allows; null when it does not parse. */
function values(field: string, min: number, max: number, names: string[] = [], base = 0): Set<number> | null {
  const out = new Set<number>();
  const num = (v: string): number => {
    const named = names.indexOf(v.toLowerCase());
    return named >= 0 ? named + base : /^\d+$/.test(v) ? Number(v) : NaN;
  };
  for (const part of field.split(',')) {
    const [range, stepText] = part.split('/');
    const step = stepText === undefined ? 1 : num(stepText);
    const all = range === '*' || range === '?';
    const [from, to] = all ? [min, max] : (range ?? '').split('-').map(num);
    const end = to ?? (stepText === undefined ? from : max);
    if (![from, end, step].every((v) => Number.isInteger(v)) || step < 1 || from! < min || end! > max) {
      return null;
    }
    for (let v = from!; v <= end!; v += step) {
      out.add(v);
    }
  }
  return out;
}

/**
 * The most days that pass between two runs of a cron schedule (1 for daily or
 * more often, 7 for weekly, 31 for monthly); null when it cannot be read. Takes
 * five fields (Velero), six with the seconds first (CloudNativePG), the `@…`
 * short forms and a leading time zone.
 */
export function scheduleGapDays(expr: string, now: Date): number | null {
  const text = expr.trim().replace(/^(CRON_)?TZ=\S+\s+/, '');
  if (text.startsWith('@every')) {
    const hours = [...text.matchAll(/(\d+(?:\.\d+)?)(h|m|s)/g)].reduce(
      (sum, [, n, unit]) => sum + Number(n) / (unit === 'h' ? 1 : unit === 'm' ? 60 : 3600),
      0,
    );
    return hours > 0 ? Math.max(1, Math.ceil(hours / 24)) : null;
  }
  if (Object.hasOwn(MACROS, text)) {
    return MACROS[text]!;
  }
  const fields = text.split(/\s+/);
  if (fields.length !== 5 && fields.length !== 6) {
    return null;
  }
  const [domField, monthField, dowField] = fields.slice(-3) as [string, string, string];
  const dom = values(domField, 1, 31);
  const month = values(monthField, 1, 12, MONTHS, 1);
  const dow = values(dowField, 0, 7, DAYS);
  if (!dom || !month || !dow) {
    return null;
  }
  const open = (f: string) => f.startsWith('*') || f.startsWith('?');
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let last: number | null = null;
  let gap = 0;
  // Two years, so a yearly schedule shows its gap.
  for (let i = 0; i <= 2 * 366; i++) {
    const day = new Date(start + i * DAY_MS);
    const wd = day.getUTCDay();
    const onDom = dom.has(day.getUTCDate());
    const onDow = dow.has(wd) || (wd === 0 && dow.has(7));
    // Cron's rule: with both fields restricted either one is enough.
    const hit =
      month.has(day.getUTCMonth() + 1) && (open(domField) || open(dowField) ? onDom && onDow : onDom || onDow);
    if (hit) {
      gap = last === null ? gap : Math.max(gap, i - last);
      last = i;
    }
  }
  return gap || null;
}

/**
 * The longest time between two runs of a cron schedule, in ms: the days of
 * `scheduleGapDays`, and within a day the widest gap between its times. Null
 * when it cannot be read.
 */
export function scheduleGapMs(expr: string, now: Date): number | null {
  const text = expr.trim().replace(/^(CRON_)?TZ=\S+\s+/, '');
  if (text === '@hourly') {
    return 3_600_000;
  }
  if (text.startsWith('@every')) {
    const ms = [...text.matchAll(/(\d+(?:\.\d+)?)(h|m|s)/g)].reduce(
      (sum, [, n, unit]) => sum + Number(n) * (unit === 'h' ? 3_600_000 : unit === 'm' ? 60_000 : 1000),
      0,
    );
    return ms || null;
  }
  const days = scheduleGapDays(text, now);
  if (days === null || text.startsWith('@')) {
    return days === null ? null : days * DAY_MS;
  }
  const [minuteField, hourField] = text.split(/\s+/).slice(-5) as [string, string];
  const minutes = values(minuteField, 0, 59);
  const hours = values(hourField, 0, 23);
  if (!minutes || !hours) {
    return null;
  }
  const times = [...hours].flatMap((h) => [...minutes].map((m) => h * 60 + m)).sort((a, b) => a - b);
  // From the last run of one day to the first of the next that has any, and between two on the same day.
  const overnight = days * 1440 - times.at(-1)! + times[0]!;
  return times.reduce((gap, at, i) => (i ? Math.max(gap, at - times[i - 1]!) : gap), overnight) * 60_000;
}

/**
 * How old the last backup may be with these schedules: the configured limit
 * is meant for a daily one (26 h: a day plus slack), a rarer schedule gets its
 * own interval plus the same slack. Several schedules: the most frequent one
 * counts. Without a readable schedule the configured limit stays.
 */
export function backupLimitHours(schedules: (string | undefined)[], configured: number, now: Date): number {
  const gaps = schedules.map((s) => (s ? scheduleGapDays(s, now) : null)).filter((g): g is number => g !== null);
  return gaps.length ? configured + (Math.min(...gaps) - 1) * 24 : configured;
}
