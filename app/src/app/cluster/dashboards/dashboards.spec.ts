import { validPath } from '@kubernanny/protocol';
import { describe, expect, it } from 'vitest';

import { DashboardPanel, PanelSeries } from '../../core/agent.model';
import { dashboardParams } from '../../core/agent-client.service';
import { formatMetric, grafanaUrl, LoadQueue, mapped, shownValue } from './dashboard-format';
import { panelRows } from './dashboard-modal';
import { H, seriesGeometry } from './series-geometry';

const series = (name: string, points: [number, number | null][]): PanelSeries => ({ name, points });

describe("Grafana's units", () => {
  it.each([
    [0.0038, { unit: 'percentunit' }, '0.38%', '0,38 %'],
    [0.2036, { unit: 's' }, '204 ms', '204 ms'],
    [43.05, { unit: 'd' }, '43.1 d', '43,1 d'],
    [8.852, { unit: 'reqps' }, '8.85 req/s', '8,85 req/s'],
    [3_374_547, { unit: 'short', decimals: 0 }, '3.37 M', '3,37 M'],
    [843, { unit: 'short', decimals: 0 }, '843', '843'],
    [2_400_000, { unit: 'Bps' }, '2.4 MB/s', '2,4 MB/s'],
    [1536, { unit: 'bytes' }, '1.5 KiB', '1,5 KiB'],
    [12.345, {}, '12.3', '12,3'],
    [5, { unit: 'something-new' }, '5', '5'],
  ])('shows %s %o', (value, as, en, de) => {
    const plain = (s: string) => s.replace(/\s/g, ' ');
    expect(plain(formatMetric(value, as, 'en'))).toBe(en);
    expect(plain(formatMetric(value, as, 'de'))).toBe(de);
  });

  it("prefers the dashboard's own words", () => {
    const words = [{ value: '1', text: 'UP' }, { from: 2, to: 5, text: 'some' }, { value: '', text: 'not set' }]; // prettier-ignore
    expect(mapped(1, words)).toBe('UP');
    expect(mapped(3, words)).toBe('some');
    expect(shownValue(null, {}, words, 'en')).toBe('not set');
    expect(shownValue('v1', {}, words, 'en')).toBe('v1');
  });
});

describe('several series in one chart', () => {
  it('stacks them, and keeps each own value for the legend', () => {
    const g = seriesGeometry([series('a', [[0, 1], [10, 1]]), series('b', [[0, 3], [10, 1]])], true)!; // prettier-ignore
    expect(g.max).toBe(4);
    expect(g.values[1]).toEqual([3, 1]);
    expect(g.shapes[1]!.ys[0]).toBeLessThan(g.shapes[0]!.ys[0]!);
  });

  it('leaves a gap where there is no value, and lays different times on one axis', () => {
    const g = seriesGeometry([series('a', [[0, 1], [10, null], [20, 1], [30, 2]]), series('b', [[15, 2]])], false)!; // prettier-ignore
    expect(g.times).toEqual([0, 10, 15, 20, 30]);
    // 0 alone, then 20 to 30.
    expect(g.shapes[0]!.line.match(/M/g)).toHaveLength(2);
    expect(g.shapes[1]!.line).toMatch(/^M(\S+) L\1$/);
  });

  it('includes zero and what is below it; nothing to draw from one moment', () => {
    const g = seriesGeometry([series('a', [[0, -5], [10, 5]])], false)!; // prettier-ignore
    expect([g.min, g.max]).toEqual([-5, 5]);
    expect(g.zero).toBeLessThan(H);
    expect(seriesGeometry([series('a', [[0, 1]])], false)).toBeNull();
    expect(seriesGeometry([], true)).toBeNull();
  });
});

describe('a dashboard', () => {
  it('groups panels by row in their order', () => {
    const p = (id: number, row?: string) => ({ id, row }) as DashboardPanel;
    expect(panelRows([p(1), p(2, 'A'), p(3, 'A'), p(4, 'B')]).map((r) => [r.title, r.panels.length])).toEqual([['', 1], ['A', 2], ['B', 1]]); // prettier-ignore
  });

  it('links to the same view in Grafana', () => {
    expect(
      grafanaUrl('https://g.example/', 'shop', 60, [{ name: 'ns', current: ['a', 'b'] }], 4),
    ).toBe('https://g.example/d/shop?from=now-60m&to=now&var-ns=a&var-ns=b&viewPanel=4');
    expect(grafanaUrl(undefined, 'shop', 60, [])).toBeNull();
  });

  it('asks with paths the protocol accepts, whatever a variable holds', () => {
    const path = `/dashboards/view?${dashboardParams({ uid: 'x' }, { ns: 'a*(b)|"ü" $__all' })}`;
    expect(validPath(path)).toBe(true);
    expect(JSON.parse(new URL(path, 'http://x').searchParams.get('vars')!)).toEqual({
      ns: 'a*(b)|"ü" $__all',
    });
  });

  it('loads a few panels at a time, and goes on after one failed', async () => {
    const queue = new LoadQueue(2);
    let active = 0;
    let most = 0;
    const load = (fail: boolean) => async () => {
      most = Math.max(most, ++active);
      await new Promise((r) => setTimeout(r, 1));
      active--;
      if (fail) {
        throw new Error('x');
      }
    };
    const done = await Promise.allSettled([1, 2, 3, 4, 5].map((n) => queue.run(load(n === 1))));
    expect(most).toBe(2);
    expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(4);
  });
});
