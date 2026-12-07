import { PanelSeries } from '../../core/agent.model';

export const W = 320;
export const H = 120;
const PAD_TOP = 6;

export interface SeriesShape {
  line: string;
  /** Filled band of a stacked series, or the area under a single one; empty otherwise. */
  area: string;
  /** Top edge per time, null where the series has no value. */
  ys: (number | null)[];
}

export interface SeriesGeometry {
  times: number[];
  xs: number[];
  shapes: SeriesShape[];
  /** Each series' own value per time (not the stacked sum). */
  values: (number | null)[][];
  min: number;
  max: number;
  zero: number;
}

/**
 * Several series in one box, on one scale that includes zero. Series may
 * have different times (Loki leaves out empty steps): all are laid on the
 * union. A gap stays a gap; a lone point becomes a dot (round line cap).
 */
export function seriesGeometry(series: PanelSeries[], stacked: boolean): SeriesGeometry | null {
  const times = [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort(
    (a, b) => a - b,
  );
  if (times.length < 2) {
    return null;
  }
  const index = new Map(times.map((t, i) => [t, i]));
  const values = series.map((s) => {
    const row: (number | null)[] = times.map(() => null);
    for (const [t, v] of s.points) {
      row[index.get(t)!] = v;
    }
    return row;
  });
  const below = times.map(() => 0);
  const bands = values.map((row) =>
    row.map((v, i) => {
      if (v === null) {
        return null;
      }
      const from = stacked ? below[i]! : 0;
      if (stacked) {
        below[i] = from + v;
      }
      return { from, to: from + v };
    }),
  );
  let min = 0;
  let max = 0;
  for (const band of bands) {
    for (const b of band) {
      if (b) {
        min = Math.min(min, b.to);
        max = Math.max(max, b.to);
      }
    }
  }
  const span = max - min || 1;
  const xs = times.map((t) => ((t - times[0]!) / (times[times.length - 1]! - times[0]!)) * W);
  const y = (v: number) => PAD_TOP + (1 - (v - min) / span) * (H - PAD_TOP);
  const at = (i: number, v: number) => `${xs[i]!.toFixed(1)},${y(v).toFixed(1)}`;
  const fill = stacked || series.length === 1;
  const shapes = bands.map((band): SeriesShape => {
    let line = '';
    let area = '';
    for (let i = 0; i < band.length; i++) {
      if (!band[i]) {
        continue;
      }
      let end = i;
      while (end + 1 < band.length && band[end + 1]) {
        end++;
      }
      const run = Array.from({ length: end - i + 1 }, (_, n) => i + n);
      const top = run.map((n) => at(n, band[n]!.to));
      line += `M${top.join(' L')}${run.length === 1 ? ` L${top[0]}` : ''} `;
      if (fill && run.length > 1) {
        const bottom = [...run].reverse().map((n) => at(n, band[n]!.from));
        area += `M${[...top, ...bottom].join(' L')} Z `;
      }
      i = end;
    }
    return { line: line.trim(), area: area.trim(), ys: band.map((b) => (b ? y(b.to) : null)) };
  });
  return { times, xs, shapes, values, min, max, zero: y(0) };
}
