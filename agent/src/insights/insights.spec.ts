import { describe, expect, it } from 'vitest';

import { de } from '../testing/i18n';
import { incidentReport } from './report';
import { cpuQuantity, helmSnippet, memQuantity, suggest } from './rightsizing';

const MI = 2 ** 20;

describe('rightsizing', () => {
  it('rounds to quantities people write', () => {
    expect(memQuantity(200 * MI)).toBe('208Mi');
    expect(memQuantity(2 * 1024 * MI)).toBe('2Gi');
    expect(cpuQuantity(37)).toBe('40m');
    expect(cpuQuantity(1000)).toBe('1');
  });

  it('lowers a request far above the peak and raises a limit the peak nearly reaches', () => {
    const over = suggest({
      namespace: 'd',
      kind: 'Deployment',
      name: 'api',
      memPeak: 180 * MI,
      cpuP95Milli: 31,
      memRequest: 512 * MI,
      memLimit: 1024 * MI,
      cpuRequestMilli: 250,
    });
    expect(over.map((s) => [s.what, s.from, s.to])).toEqual([
      ['memRequest', '512Mi', '224Mi'],
      ['cpuRequest', '250m', '40m'],
    ]);
    expect(de(over[0]!.why)).toContain('nie mehr als 35 %');
    const tight = suggest({
      namespace: 'd',
      kind: 'Deployment',
      name: 'w',
      memPeak: 241 * MI,
      cpuP95Milli: 12,
      memRequest: 128 * MI,
      memLimit: 256 * MI,
      cpuRequestMilli: 50,
    });
    expect(tight.map((s) => [s.what, s.to])).toEqual([['memLimit', '320Mi']]);
  });

  it('leaves a well-sized workload alone, and writes the Helm values with the suggestions applied', () => {
    expect(
      suggest({
        namespace: 'd',
        kind: 'Deployment',
        name: 'ok',
        memPeak: 100 * MI,
        cpuP95Milli: 40,
        memRequest: 128 * MI,
        memLimit: 256 * MI,
        cpuRequestMilli: 50,
      }),
    ).toEqual([]);
    const row = {
      namespace: 'd',
      kind: 'Deployment',
      name: 'api',
      memPeak: 180 * MI,
      cpuP95Milli: 31,
      memRequest: 512 * MI,
      memLimit: 1024 * MI,
      cpuRequestMilli: 250,
    };
    expect(helmSnippet({ ...row, suggestions: suggest(row) })).toBe(
      'resources:\n  requests:\n    cpu: 40m\n    memory: 224Mi\n  limits:\n    memory: 1Gi',
    );
  });
});

describe('incident report', () => {
  const episode = {
    id: 'pods/default/Deployment/web',
    title: { $t: 'raw', p: { text: 'web: CrashLoopBackOff' } },
    severity: 'critical' as const,
    module: 'pods',
    start: Date.parse('2026-12-02T04:10:00Z'),
    end: Date.parse('2026-12-02T04:31:00Z'),
    silenced: false,
  };
  const action = (at: string, issueId = episode.id) => ({
    at,
    issueId,
    type: 'restart',
    by: 'Nicos Pixel',
    done: { $t: 'raw', p: { text: 'restarted' } },
  });

  it('collects the episode and the actions run on it, from shortly before it opened to its end', () => {
    const report = incidentReport(
      [episode as never],
      episode.id,
      episode.start,
      undefined,
      [
        action('2026-12-02T04:07:00Z'),
        action('2026-12-02T04:20:00Z'),
        action('2026-12-02T05:00:00Z'),
        action('2026-12-02T04:20:00Z', 'other'),
      ] as never,
      Date.parse('2026-12-02T06:00:00Z'),
    )!;
    expect(report).toMatchObject({ durationMs: 21 * 60_000, end: '2026-12-02T04:31:00.000Z', severity: 'critical' });
    expect(report.actions.map((a) => a.at)).toEqual(['2026-12-02T04:07:00Z', '2026-12-02T04:20:00Z']);
  });

  it('knows nothing of an episode that is not there', () => {
    expect(incidentReport([], 'x', 1, undefined, [], 2)).toBeNull();
  });
});
