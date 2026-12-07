import { DashboardVariable, ShownAs, ValueMapping } from '../../core/agent.model';
import { bytes, NO_VALUE } from '../../core/format';
import { Lang, LOCALE } from '../../i18n/lang';

/** Grafana's stored value for "All". */
export const ALL = '$__all';

const PER_SECOND: Record<string, string> = {
  reqps: 'req/s',
  ops: 'ops/s',
  cps: 'c/s',
  rps: 'r/s',
  wps: 'w/s',
  iops: 'io/s',
  eps: 'evt/s',
  mps: 'msg/s',
  pps: 'p/s',
};
const CURRENCY: Record<string, string> = {
  currencyUSD: 'USD',
  currencyEUR: 'EUR',
  currencyGBP: 'GBP',
  currencyCHF: 'CHF',
};
/** Seconds per Grafana time unit. */
const TIME: Record<string, number> = {
  ns: 1e-9,
  µs: 1e-6,
  ms: 1e-3,
  s: 1,
  m: 60,
  h: 3600,
  d: 86_400,
};
const PLAIN: Record<string, string> = {
  celsius: '°C',
  fahrenheit: '°F',
  watt: 'W',
  kwatt: 'kW',
  kwatth: 'kWh',
  volt: 'V',
  amp: 'A',
  hertz: 'Hz',
  humidity: '%',
  percent: '%',
};

/** Decimals that say enough: 1234, 12.3, 1.23, 0.0123. */
function digits(v: number): number {
  const a = Math.abs(v);
  if (a === 0 || (Number.isInteger(v) && a < 1e6) || a >= 100) {
    return 0;
  }
  return a >= 10 ? 1 : a >= 1 ? 2 : Math.min(6, 1 - Math.floor(Math.log10(a)));
}

function plain(v: number, lang: Lang, decimals?: number): string {
  return new Intl.NumberFormat(LOCALE[lang], {
    minimumFractionDigits: decimals ?? 0,
    maximumFractionDigits: decimals ?? digits(v),
  }).format(v);
}

/** 12 300 as "12.3 k": thousands by 1000, like Grafana's "short". */
function short(v: number, lang: Lang, decimals?: number, units = ['', 'K', 'M', 'B', 'T']): string {
  let i = 0;
  let n = v;
  while (Math.abs(n) >= 1000 && i < units.length - 1) {
    n /= 1000;
    i++;
  }
  const text = plain(n, lang, i > 0 && decimals === 0 ? undefined : decimals);
  return units[i] ? `${text} ${units[i]}` : text;
}

function time(seconds: number, lang: Lang, decimals?: number): string {
  const a = Math.abs(seconds);
  const [divisor, unit] =
    a >= 86_400
      ? [86_400, 'd']
      : a >= 3600
        ? [3600, 'h']
        : a >= 60
          ? [60, 'min']
          : a >= 1 || a === 0
            ? [1, 's']
            : a >= 1e-3
              ? [1e-3, 'ms']
              : [1e-6, 'µs'];
  return `${plain(seconds / divisor, lang, decimals)} ${unit}`;
}

/** A number with one of Grafana's units; one this app does not know is shown without. */
export function formatMetric(v: number | null, { unit, decimals }: ShownAs, lang: Lang): string {
  if (v === null || !Number.isFinite(v)) {
    return NO_VALUE;
  }
  if (!unit || unit === 'none') {
    return plain(v, lang, decimals);
  }
  const space = lang === 'de' ? ' ' : '';
  if (unit === 'percentunit' || unit === 'percent') {
    const p = unit === 'percent' ? v : v * 100;
    return `${plain(p, lang, decimals ?? Math.min(2, digits(p)))}${space}%`;
  }
  if (TIME[unit] !== undefined) {
    return time(v * TIME[unit], lang, decimals);
  }
  if (CURRENCY[unit]) {
    return new Intl.NumberFormat(LOCALE[lang], {
      style: 'currency',
      currency: CURRENCY[unit],
      minimumFractionDigits: decimals ?? 2,
      maximumFractionDigits: decimals ?? (Math.abs(v) < 0.1 ? 4 : 2),
    }).format(v);
  }
  switch (unit) {
    case 'bytes':
      return v < 0 ? `-${bytes(-v, lang)}` : bytes(v, lang);
    case 'binBps':
      return `${bytes(v, lang)}/s`;
    case 'decbytes':
      return short(v, lang, decimals, ['B', 'kB', 'MB', 'GB', 'TB', 'PB']);
    case 'Bps':
      return `${short(v, lang, decimals, ['B', 'kB', 'MB', 'GB', 'TB'])}/s`;
    case 'bits':
    case 'decbits':
      return short(v, lang, decimals, ['b', 'kb', 'Mb', 'Gb', 'Tb']);
    case 'bps':
    case 'binbps':
      return `${short(v, lang, decimals, ['b', 'kb', 'Mb', 'Gb', 'Tb'])}/s`;
  }
  if (PER_SECOND[unit]) {
    return `${short(v, lang, decimals)} ${PER_SECOND[unit]}`;
  }
  if (PLAIN[unit]) {
    return `${plain(v, lang, decimals)} ${PLAIN[unit]}`;
  }
  if (unit.startsWith('suffix:')) {
    return `${plain(v, lang, decimals)} ${unit.slice(7)}`;
  }
  if (unit.startsWith('prefix:')) {
    return `${unit.slice(7)}${plain(v, lang, decimals)}`;
  }
  return short(v, lang, decimals);
}

/** The dashboard's own word for a value ("UP" for 1), if it has one. */
export function mapped(v: string | number | null, mappings: ValueMapping[]): string | null {
  const key = String(v ?? '');
  const hit = mappings.find((m) =>
    m.value !== undefined
      ? m.value === key
      : typeof v === 'number' && v >= (m.from ?? -Infinity) && v <= (m.to ?? Infinity),
  );
  return hit?.text ?? null;
}

/** A cell or value as it is shown: the dashboard's word for it, a formatted number, or the text. */
export function shownValue(
  v: string | number | null,
  as: ShownAs,
  mappings: ValueMapping[],
  lang: Lang,
): string {
  return (
    mapped(v, mappings) ??
    (typeof v === 'string' ? v : v === null ? NO_VALUE : formatMetric(v, as, lang))
  );
}

/** "12:05" within a day, else "Mo 12:05": the time under the finger. */
export function pointTime(ms: number, minutes: number, lang: Lang): string {
  return new Date(ms).toLocaleString(LOCALE[lang], {
    ...(minutes > 720 ? { weekday: 'short' } : {}),
    hour: lang === 'de' ? '2-digit' : 'numeric',
    minute: '2-digit',
  });
}

/** Grafana's own page of a dashboard with the same range and variables, and one of its panels when given. */
export function grafanaUrl(
  base: string | undefined,
  uid: string,
  minutes: number,
  variables: Pick<DashboardVariable, 'name' | 'current'>[],
  panel?: number,
): string | null {
  if (!base) {
    return null;
  }
  const params = new URLSearchParams({ from: `now-${minutes}m`, to: 'now' });
  for (const v of variables) {
    v.current.forEach((value) => params.append(`var-${v.name}`, value));
  }
  if (panel !== undefined) {
    params.set('viewPanel', String(panel));
  }
  return `${base.replace(/\/+$/, '')}/d/${encodeURIComponent(uid)}?${params}`;
}

/** Runs at most `size` calls at once: a dashboard has dozens of panels, the agent answers a few at a time. */
export class LoadQueue {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly size: number) {}

  async run<T>(load: () => Promise<T>): Promise<T> {
    if (this.active >= this.size) {
      // Woken by a finishing call, which hands its slot over.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await load();
    } finally {
      const next = this.waiting.shift();
      if (next) {
        next();
      } else {
        this.active--;
      }
    }
  }
}
