import { describe, expect, it } from 'vitest';

import { DemoKubeClient } from '../../demo/demo-cluster';
import { FullNode } from '../../inventory/inventory';
import { de, en } from '../../testing/i18n';
import { evaluateOsSupport } from './evaluate';
import { OS_EOL, osLabel, osVersion } from './systems';

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const table = {
  debian: {
    '13': { eol: '2030-06-30', extended: '2035-06-30' },
    '12': { eol: '2028-06-30', extended: '2033-06-30' },
    '11': { eol: '2026-08-31', extended: '2031-06-30' },
  },
  ubuntu: {
    '26.10': { eol: '2027-07-15' },
    '26.04': { eol: '2031-05-29', extended: '2036-04-23' },
    '25.10': { eol: '2026-07-09' },
  },
  fedora: { '43': { eol: '2026-12-02' } },
};
const node = (name: string, osImage?: string) => ({ node: name, osImage });

describe('osVersion', () => {
  it.each([
    ['Ubuntu 22.04.5 LTS', 'ubuntu', '22.04', 'Ubuntu 22.04'],
    ['Ubuntu 26.10', 'ubuntu', '26.10', 'Ubuntu 26.10'],
    ['Debian GNU/Linux 12 (bookworm)', 'debian', '12', 'Debian 12'],
    ['Red Hat Enterprise Linux 9.4 (Plow)', 'rhel', '9', 'Red Hat Enterprise Linux 9'],
    ['Red Hat Enterprise Linux Server 7.9 (Maipo)', 'rhel', '7', 'Red Hat Enterprise Linux 7'],
    ['Rocky Linux 10.0 (Red Quartz)', 'rocky-linux', '10', 'Rocky Linux 10'],
    ['AlmaLinux 9.4 (Seafoam Ocelot)', 'almalinux', '9', 'AlmaLinux 9'],
    ['Oracle Linux Server 8.9', 'oracle-linux', '8', 'Oracle Linux 8'],
    ['CentOS Stream 9', 'centos-stream', '9', 'CentOS Stream 9'],
    ['CentOS Linux 7 (Core)', 'centos', '7', 'CentOS Linux 7'],
    ['Fedora Linux 43 (Server Edition)', 'fedora', '43', 'Fedora Linux 43'],
    ['openSUSE Leap 15.6', 'opensuse', '15.6', 'openSUSE Leap 15.6'],
    ['SUSE Linux Enterprise Server 15 SP6', 'sles', '15.6', 'SUSE Linux Enterprise Server 15 SP6'],
    ['SUSE Linux Enterprise Server 16.0', 'sles', '16.0', 'SUSE Linux Enterprise Server 16.0'],
    ['Amazon Linux 2', 'amazon-linux', '2', 'Amazon Linux 2'],
    ['Amazon Linux 2023.6.20241212', 'amazon-linux', '2023', 'Amazon Linux 2023'],
    ['Alpine Linux v3.22', 'alpine-linux', '3.22', 'Alpine Linux 3.22'],
  ])('reads %s, and the shipped table knows it', (osImage, distribution, release, label) => {
    const os = osVersion(osImage);
    expect(os).toEqual({ distribution, release });
    expect(osLabel(os!)).toBe(label);
    expect(OS_EOL[distribution]?.[release]?.eol).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it.each([
    'Talos (v1.9.1)',
    'Flatcar Container Linux by Kinvolk 4081.2.1 (Oklo)',
    'Bottlerocket OS 1.32.0 (aws-k8s-1.31)',
    'Container-Optimized OS from Google',
    'Fedora CoreOS 43.20261110.3.1',
    'Fedora Linux 43.20261110.3.1 (CoreOS)',
    'Fedora Linux 43 (CoreOS)',
    'Red Hat Enterprise Linux CoreOS 416.94.202406172220-0',
    'openSUSE Leap Micro 5.5',
    'openSUSE Tumbleweed',
    'SUSE Linux Enterprise Micro 5.5',
    'Debian GNU/Linux forky/sid',
    'Raspbian GNU/Linux 11 (bullseye)',
    'Alpine Linux edge',
    '',
    undefined,
  ])('does not take %s for a release it has dates for', (osImage) => {
    expect(osVersion(osImage)).toBeNull();
  });
});

describe('evaluateOsSupport', () => {
  it('raises one warning per version past its end, with its nodes, where to go and extended support', () => {
    const { issues } = evaluateOsSupport(
      [node('a', 'Debian GNU/Linux 11 (bullseye)'), node('b', 'Debian GNU/Linux 11 (bullseye)')],
      at('2026-12-27'),
      table,
    );
    expect(issues).toHaveLength(1);
    expect(de(issues[0]!)).toMatchObject({
      id: 'os-support/debian-11',
      severity: 'warning',
      title: 'Debian 11 bekommt keine Updates mehr',
      cause:
        'Seit dem 31.08.2026 gibt es dafür keine kostenlosen Sicherheitsupdates mehr. Betroffen: a, b. Stelle die Nodes nacheinander auf eine gepflegte Version um, z. B. Debian 13: Node leeren, aktualisieren oder neu aufsetzen, wieder freigeben. Mit erweitertem Support des Herstellers gibt es Updates bis zum 30.06.2031. Hast du ihn, kannst du das Problem stummschalten.',
    });
    expect(en(issues[0]!).cause).toContain('no free security updates for it since 2026-08-31');
  });

  it('hints from 120 days before the end, warns from 60, and is quiet before', () => {
    const severity = (iso: string) =>
      evaluateOsSupport([node('a', 'Debian GNU/Linux 11 (bullseye)')], at(iso), table).issues[0]?.severity;
    expect(severity('2026-05-02')).toBeUndefined();
    expect(severity('2026-05-04')).toBe('info');
    expect(severity('2026-07-01')).toBe('info');
    expect(severity('2026-07-03')).toBe('warning');
    expect(severity('2026-08-31')).toBe('warning');
  });

  it('suggests the release maintained longest, not the newest, and none when the table has none', () => {
    const cause = (osImage: string) =>
      en(evaluateOsSupport([node('a', osImage)], at('2026-12-27'), table).issues[0]!).cause;
    expect(cause('Ubuntu 25.10')).toContain('e.g. Ubuntu 26.04,');
    expect(cause('Ubuntu 25.10')).not.toContain('extended support');
    expect(cause('Fedora Linux 43 (Server Edition)')).toContain('to a maintained version, one after');
  });

  it('cuts a long list of nodes', () => {
    const nodes = Array.from({ length: 8 }, (_, i) => node(`n${i}`, 'Ubuntu 25.10'));
    expect(en(evaluateOsSupport(nodes, at('2026-12-27'), table).issues[0]!).cause).toContain(
      'Affected: n0, n1, n2, n3, n4 and 3 more.',
    );
  });

  it('says nothing about systems or versions it does not know, but counts them', () => {
    const state = evaluateOsSupport(
      [node('a', 'Talos (v1.9.1)'), node('b', 'Debian GNU/Linux 14 (forky)'), node('c'), node('d', 'Ubuntu 26.04 LTS')],
      at('2026-12-27'),
      table,
    );
    expect(state.issues).toEqual([]);
    expect(state.unknown).toEqual(['a', 'b', 'c']);
    expect(state.systems).toEqual([{ label: 'Ubuntu 26.04', eol: '2031-05-29', severity: null }]);
  });

  it('finds the forgotten node of the broken demo and nothing in the healthy one', async () => {
    const issues = async (scenario: 'broken' | 'healthy') => {
      const nodes = await new DemoKubeClient(undefined, scenario).list<FullNode>('/api/v1/nodes');
      return evaluateOsSupport(
        nodes!.map((n) => ({ node: n.metadata.name, osImage: n.status?.nodeInfo?.osImage })),
        at('2026-12-27'),
      ).issues.map((i) => i.id);
    };
    expect(await issues('broken')).toEqual(['os-support/debian-11']);
    expect(await issues('healthy')).toEqual([]);
  });
});
