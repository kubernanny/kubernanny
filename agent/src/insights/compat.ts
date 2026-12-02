import { UPSTREAM, UPSTREAM_COMPILED } from '../data/upstream.generated';
import type { Detected } from '../discovery/discovery';
import { releaseVersion } from '../modules/vulnerabilities/versions';

/**
 * Which Kubernetes minors the operators that run a cluster support, per
 * release of theirs, as their projects publish it. The tables come from
 * data/upstream.generated.ts, which agent/scripts/update-upstream.mjs writes
 * from each project's own page and a weekly workflow keeps current (it opens
 * a pull request when a table changes). The agent itself fetches nothing.
 *
 * Nothing is guessed: a release missing from a table is "unknown", and the
 * check says so instead of passing.
 */
export const COMPAT_COMPILED = UPSTREAM_COMPILED;

interface Matrix {
  /** Catalog id of the component. */
  id: string;
  name: string;
  /** Release (major.minor) → supported Kubernetes minors, and those only tested. */
  releases: Record<string, { supported: number[]; tested?: number[] }>;
  /** Projects that publish only a minimum: release → lowest Kubernetes minor. */
  minimum?: Record<string, number>;
  source: string;
}

export const MATRICES: Matrix[] = [
  {
    id: 'cnpg',
    name: 'CloudNativePG',
    source: 'https://cloudnative-pg.io/documentation/current/supported_releases/',
    releases: UPSTREAM.matrices.cnpg ?? {},
  },
  {
    id: 'argocd',
    name: 'Argo CD',
    source: 'https://argo-cd.readthedocs.io/en/stable/operator-manual/tested-kubernetes-versions/',
    releases: UPSTREAM.matrices.argocd ?? {},
  },
  {
    id: 'cert-manager',
    name: 'cert-manager',
    source: 'https://cert-manager.io/docs/releases/',
    releases: UPSTREAM.matrices['cert-manager'] ?? {},
  },
  {
    id: 'longhorn',
    name: 'Longhorn',
    source: 'https://longhorn.io/docs/latest/deploy/install/',
    releases: {},
    minimum: UPSTREAM.minimum.longhorn ?? {},
  },
];

export interface CompatRow {
  id: string;
  name: string;
  version: string;
  /** ok: supported; warning: tested but not supported; critical: not supported; unknown: not in the table. */
  status: 'ok' | 'warning' | 'critical' | 'unknown';
  /** "1.33 to 1.36", or "from 1.25" for a minimum. */
  range: string | null;
  source: string;
}

function majorMinor(version: string | undefined): string | null {
  const v = releaseVersion(version);
  return v ? v.split('.').slice(0, 2).join('.') : null;
}

function rangeText(minors: number[]): string {
  const sorted = [...minors].sort((a, b) => a - b);
  return `1.${sorted[0]} – 1.${sorted.at(-1)}`;
}

/** Every detected component with a matrix, judged for Kubernetes 1.<target>; each installed copy once per version. */
export function componentCompat(detected: Detected[], target: number): CompatRow[] {
  const out: CompatRow[] = [];
  for (const d of detected) {
    const m = MATRICES.find((x) => x.id === d.entry.id);
    if (!m) {
      continue;
    }
    const versions = new Set((d.instances?.length ? d.instances.map((i) => i.version) : [d.version]).filter(Boolean));
    for (const version of versions as Set<string>) {
      const mm = majorMinor(version);
      const rel = mm ? m.releases[mm] : undefined;
      const min = mm ? m.minimum?.[mm] : undefined;
      let status: CompatRow['status'] = 'unknown';
      let range: string | null = null;
      if (rel) {
        range = rangeText(rel.supported);
        status = rel.supported.includes(target) ? 'ok' : rel.tested?.includes(target) ? 'warning' : 'critical';
      } else if (min !== undefined) {
        range = `≥ 1.${min}`;
        // A minimum says nothing about newer minors: below it is a no, above it stays a question.
        status = target < min ? 'critical' : 'unknown';
      }
      out.push({ id: m.id, name: m.name, version, status, range, source: m.source });
    }
  }
  return out;
}
