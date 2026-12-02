import { describe, expect, it } from 'vitest';

import type { Detected } from '../discovery/discovery';
import { componentCompat, MATRICES } from './compat';

const det = (id: string, ...versions: string[]): Detected =>
  ({
    entry: { id },
    namespace: 'x',
    version: versions[0],
    workloads: [],
    services: [],
    links: [],
    instances: versions.map((version, i) => ({ namespace: `ns${i}`, name: id, version, ready: 1, desired: 1 })),
  }) as unknown as Detected;

describe('componentCompat', () => {
  it('judges each copy by its release line', () => {
    const rows = componentCompat([det('cert-manager', 'v1.18.2'), det('argocd', 'v3.1.2'), det('cnpg', '1.30.0')], 34);
    expect(rows.map((r) => [r.name, r.status])).toEqual([
      ['cert-manager', 'critical'],
      ['Argo CD', 'ok'],
      ['CloudNativePG', 'ok'],
    ]);
    expect(rows[0].range).toBe('1.29 – 1.33');
  });

  it('knows "tested but not supported"', () => {
    expect(componentCompat([det('cnpg', '1.30.2')], 37)[0].status).toBe('warning');
  });

  it('never passes what it does not know', () => {
    expect(componentCompat([det('argocd', 'v9.9.0')], 34)[0]).toMatchObject({ status: 'unknown', range: null });
    // Longhorn publishes a minimum only: above it is still a question.
    expect(componentCompat([det('longhorn', 'v1.9.0')], 36)[0]).toMatchObject({ status: 'unknown', range: '≥ 1.25' });
    expect(componentCompat([det('longhorn', 'v1.9.0')], 24)[0].status).toBe('critical');
  });

  it('lists each installed version once', () => {
    expect(componentCompat([det('cnpg', '1.26.1', '1.26.1', '1.27.0')], 33)).toHaveLength(2);
  });

  it('ignores components without a matrix', () => {
    expect(componentCompat([det('traefik', 'v3.4.0')], 34)).toEqual([]);
    expect(MATRICES.every((m) => m.source.startsWith('https://'))).toBe(true);
  });
});
