import { describe, expect, it } from 'vitest';

import { UPSTREAM } from '../../data/upstream.generated';
import { de, en } from '../../testing/i18n';
import { evaluateOsSupport, osRelease } from './evaluate';

const table = {
  ubuntu: { '22.04': { eol: '2027-06-01', extended: '2032-04-21' }, '24.10': { eol: '2025-07-10' } },
  debian: { '11': { eol: '2026-08-31', extended: '2031-06-30' }, '12': { eol: '2028-06-30' } },
};
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const node = (name: string, osImage?: string) => ({ name, osImage });

describe('osRelease', () => {
  it.each([
    ['Ubuntu 24.04.1 LTS', 'ubuntu', '24.04'],
    ['Debian GNU/Linux 12 (bookworm)', 'debian', '12'],
    ['Rocky Linux 9.4 (Blue Onyx)', 'rocky-linux', '9'],
    ['AlmaLinux 10.0 (Purple Lion)', 'almalinux', '10'],
    ['CentOS Linux 7 (Core)', 'centos', '7'],
    ['CentOS Stream 9', 'centos-stream', '9'],
    ['Fedora Linux 42 (Server Edition)', 'fedora', '42'],
    ['openSUSE Leap 15.6', 'opensuse', '15.6'],
  ])('reads %s', (image, product, release) => {
    expect(osRelease(image)).toMatchObject({ product, release });
  });

  it.each([
    'Talos (v1.9.1)',
    'Flatcar Container Linux by Kinvolk 4081.2.0 (Oklo)',
    'Fedora Linux 42 (CoreOS)',
    'Fedora CoreOS 41.20250105.3.0',
    'Raspbian GNU/Linux 12 (bookworm)',
    'Debian GNU/Linux trixie/sid',
    'openSUSE Tumbleweed',
    'Bottlerocket OS 1.30.0',
    '',
    undefined,
  ])('does not judge %s', (image) => {
    expect(osRelease(image)).toBeNull();
  });
});

describe('os-support', () => {
  it('warns once per release past its end and names the nodes', () => {
    const { issues } = evaluateOsSupport(
      [node('b', 'Ubuntu 24.10'), node('a', 'Ubuntu 24.10'), node('c', 'Debian GNU/Linux 12 (bookworm)')],
      at('2026-12-01'),
      table,
    );

    expect(issues).toHaveLength(1);
    expect(de(issues[0]!)).toMatchObject({
      id: 'os-support/ubuntu-24.10',
      severity: 'warning',
      actions: [],
      title: 'Ubuntu 24.10 bekommt keine Updates mehr',
      cause:
        'Die Distribution schließt seit dem 10.07.2025 keine Sicherheitslücken mehr. Betroffen: a, b. Aktualisiere die Nodes nacheinander oder setze sie mit einer neueren Version neu auf.',
    });
  });

  it('only hints while extended support runs, and warns once that is over', () => {
    const old = [node('a', 'Debian GNU/Linux 11 (bullseye)')];

    const hint = evaluateOsSupport(old, at('2026-12-01'), table).issues[0]!;
    expect(hint.severity).toBe('info');
    expect(en(hint).cause).toContain('Extended support (Ubuntu Pro, Debian ELTS) runs until 2031-06-30');
    expect(evaluateOsSupport(old, at('2031-07-02'), table).issues[0]).toMatchObject({ severity: 'warning' });
  });

  it('hints in the 90 days before the end and is quiet earlier', () => {
    const nodes = [node('a', 'Ubuntu 22.04.5 LTS')];

    expect(evaluateOsSupport(nodes, at('2027-02-01'), table).issues).toEqual([]);
    const issue = evaluateOsSupport(nodes, at('2027-05-02'), table).issues[0]!;
    expect(issue.severity).toBe('info');
    expect(en(issue).title).toBe('Ubuntu 22.04: support ends in 30 days');
  });

  it('counts what it cannot judge instead of guessing', () => {
    expect(
      evaluateOsSupport([node('a', 'Talos (v1.9.1)'), node('b'), node('c', 'Ubuntu 99.04')], at('2026-12-01'), table),
    ).toEqual({ issues: [], firstEol: null, unknown: 3 });
  });

  it('ships dates for every distribution it recognises', () => {
    for (const product of [
      'almalinux',
      'centos',
      'centos-stream',
      'debian',
      'fedora',
      'opensuse',
      'rocky-linux',
      'ubuntu',
    ]) {
      expect(Object.keys(UPSTREAM.osEol[product] ?? {}).length, product).toBeGreaterThan(0);
    }
    expect(UPSTREAM.osEol['ubuntu']?.['24.04']?.eol).toMatch(/^2029-/);
  });
});
