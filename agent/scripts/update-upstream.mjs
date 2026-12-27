/**
 * Refreshes the upstream data the agent ships with, so nobody keeps version
 * tables by hand:
 *
 * - the end of life of every Kubernetes minor (endoflife.date, which follows
 *   kubernetes.io/releases);
 * - the end of support of every release of the Linux distributions nodes run
 *   (endoflife.date, MIT licence);
 * - which Kubernetes minors CloudNativePG, Argo CD and cert-manager support
 *   per release, and the minimum Longhorn needs, from each project's own
 *   published table (the same sources as a CI compatibility check would use).
 *
 * Writes src/data/upstream.generated.ts. Run by the image build in
 * .github/workflows/ci.yml before every agent image, so each release ships
 * current data without anyone maintaining it; the committed copy is the
 * fallback when a source is unreachable. To refresh that copy by hand:
 *
 *   cd agent && npm run upstream:update
 *
 * Fails, and writes nothing, when a source cannot be fetched or yields no
 * rows: an empty table would make the checks say "unknown" everywhere, and a
 * half-parsed one would make them wrong. Nothing is guessed: a release a
 * source does not list stays out.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'upstream.generated.ts');
const RAW = 'https://raw.githubusercontent.com';

async function get(url, { optional = false } = {}) {
  const res = await fetch(url, { headers: { 'user-agent': 'kubernanny-upstream-update' } });
  if (res.status === 404 && optional) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`${url}: HTTP ${res.status}`);
  }
  return res.text();
}

const minorOf = (v) => {
  const m = /^v?1\.(\d+)/.exec(String(v).trim());
  return m ? Number(m[1]) : null;
};
const minors = (text) =>
  [...String(text).matchAll(/v?1\.(\d+)/g)].map((m) => Number(m[1])).filter((n) => n >= 10 && n < 100);
const span = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const cells = (line) =>
  line
    .split('|')
    .slice(1, -1)
    .map((c) => c.trim());

function need(what, rows) {
  if (Object.keys(rows).length === 0) {
    throw new Error(`${what}: no rows parsed, the source changed its format`);
  }
  return rows;
}

/** Markdown tables of a page: each with its header cells and rows. */
function tables(md) {
  const out = [];
  let cur = null;
  for (const line of md.split('\n')) {
    if (!line.trim().startsWith('|')) {
      cur = null;
      continue;
    }
    if (/^\|[\s:|-]+\|$/.test(line.trim())) {
      continue;
    }
    if (!cur) {
      cur = { header: cells(line).map((c) => c.toLowerCase()), rows: [] };
      out.push(cur);
    } else {
      cur.rows.push(cells(line));
    }
  }
  return out;
}

async function kubernetes() {
  const cycles = JSON.parse(await get('https://endoflife.date/api/kubernetes.json'));
  const eol = {};
  for (const c of cycles) {
    const minor = minorOf(c.cycle);
    if (minor !== null && minor >= 20 && /^\d{4}-\d{2}-\d{2}$/.test(String(c.eol))) {
      eol[minor] = c.eol;
    }
  }
  return need('kubernetes', eol);
}

/** Distributions the os-support check recognises, as endoflife.date names them. */
const DISTRIBUTIONS = [
  'almalinux',
  'alpine-linux',
  'amazon-linux',
  'centos',
  'centos-stream',
  'debian',
  'fedora',
  'opensuse',
  'oracle-linux',
  'rhel',
  'rocky-linux',
  'sles',
  'ubuntu',
];
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));

async function operatingSystems() {
  const out = {};
  await Promise.all(
    DISTRIBUTIONS.map(async (id) => {
      const { result } = JSON.parse(await get(`https://endoflife.date/api/v1/products/${id}/`));
      const releases = {};
      for (const r of result.releases) {
        // Older ones never ran a Kubernetes this agent works with.
        if (isDate(r.eolFrom) && r.eolFrom >= '2019') {
          releases[r.name] = { eol: r.eolFrom, ...(isDate(r.eoesFrom) ? { extended: r.eoesFrom } : {}) };
        }
      }
      out[id] = need(id, releases);
    }),
  );
  return Object.fromEntries(DISTRIBUTIONS.map((id) => [id, out[id]]));
}

async function cnpg() {
  const md = await get(`${RAW}/cloudnative-pg/cloudnative-pg/main/docs/src/supported_releases.md`);
  const releases = {};
  for (const t of tables(md)) {
    const sup = t.header.findIndex((h) => h.startsWith('supported kubernetes'));
    if (sup < 0) {
      continue;
    }
    const tested = t.header.findIndex((h) => h.startsWith('tested'));
    for (const row of t.rows) {
      const m = /^(\d+\.\d+)\.x/.exec(row[0] ?? '');
      if (m && !releases[m[1]]) {
        releases[m[1]] = {
          supported: minors(row[sup]),
          ...(tested >= 0 && minors(row[tested]).length ? { tested: minors(row[tested]) } : {}),
        };
      }
    }
  }
  return need('cloudnative-pg', releases);
}

async function argocd() {
  // Each release branch's page lists itself and the two before; walk the branches until two in a row are missing.
  const releases = {};
  for (let major = 2; major <= 9; major++) {
    let misses = 0;
    for (let minor = major === 2 ? 10 : 0; misses < 2 && minor < 60; minor++) {
      const md = await get(
        `${RAW}/argoproj/argo-cd/release-${major}.${minor}/docs/operator-manual/tested-kubernetes-versions.md`,
        {
          optional: true,
        },
      );
      if (!md) {
        misses++;
        continue;
      }
      misses = 0;
      for (const t of tables(md)) {
        for (const row of t.rows) {
          if (/^\d+\.\d+$/.test(row[0] ?? '') && minors(row[1]).length) {
            releases[row[0]] = { supported: minors(row[1]) };
          }
        }
      }
    }
    if (misses >= 2 && !Object.keys(releases).some((r) => r.startsWith(`${major}.`))) {
      break;
    }
  }
  return need('argo-cd', releases);
}

async function certManager() {
  const md = await get(`${RAW}/cert-manager/website/master/content/docs/releases/README.md`);
  const releases = {};
  for (const t of tables(md)) {
    const k8s = t.header.findIndex((h) => h.includes('kubernetes'));
    if (k8s < 0) {
      continue;
    }
    for (const row of t.rows) {
      const m = /^\[(\d+\.\d+)\]/.exec(row[0] ?? '');
      // "1.33 → 1.36 / 4.20 → 4.22": the part before the slash is Kubernetes, the rest OpenShift.
      const range = minors((row[k8s] ?? '').split('/')[0]);
      if (m && range.length >= 2 && !releases[m[1]]) {
        releases[m[1]] = { supported: span(range[0], range.at(-1)) };
      }
    }
  }
  return need('cert-manager', releases);
}

async function longhorn() {
  const minimum = {};
  let misses = 0;
  for (let minor = 6; misses < 2 && minor < 60; minor++) {
    const chart = await get(`${RAW}/longhorn/longhorn/v1.${minor}.0/chart/Chart.yaml`, { optional: true });
    if (!chart) {
      misses++;
      continue;
    }
    misses = 0;
    const m = /^kubeVersion:\s*["']?>=\s*v?1\.(\d+)/m.exec(chart);
    if (m) {
      minimum[`1.${minor}`] = Number(m[1]);
    }
  }
  return need('longhorn', minimum);
}

const sortKeys = (o) =>
  Object.fromEntries(
    Object.entries(o).sort(([a], [b]) => {
      const [a1, a2] = a.split('.').map(Number);
      const [b1, b2] = b.split('.').map(Number);
      return b1 - a1 || (b2 ?? 0) - (a2 ?? 0);
    }),
  );

const [k8s, os, cnpgR, argoR, cmR, lhR] = await Promise.all([
  kubernetes(),
  operatingSystems(),
  cnpg(),
  argocd(),
  certManager(),
  longhorn(),
]);
const data = {
  kubernetesEol: Object.fromEntries(Object.entries(k8s).sort(([a], [b]) => Number(a) - Number(b))),
  osEol: os,
  matrices: {
    cnpg: sortKeys(cnpgR),
    argocd: sortKeys(argoR),
    'cert-manager': sortKeys(cmR),
  },
  minimum: { longhorn: sortKeys(lhR) },
};

const body = JSON.stringify(data, null, 2);
// Prettier reformats the file afterwards, so "changed?" is decided by a hash of the data, not by the text.
const hash = createHash('sha256').update(body).digest('hex').slice(0, 16);
let previous = '';
try {
  previous = readFileSync(OUT, 'utf8');
} catch {
  // first run
}
if (previous.includes(`data-hash: ${hash}`)) {
  console.log('upstream data unchanged');
  process.exit(0);
}
const today = new Date().toISOString().slice(0, 10);
writeFileSync(
  OUT,
  `// Generated by agent/scripts/update-upstream.mjs on ${today}. Do not edit: run \`npm run upstream:update\`.
// data-hash: ${hash}
// Sources: endoflife.date (Kubernetes, Linux distributions), and the published support tables of CloudNativePG, Argo CD, cert-manager, Longhorn.

export const UPSTREAM_COMPILED = '${today}';

export const UPSTREAM: {
  kubernetesEol: Record<string, string>;
  osEol: Record<string, Record<string, { eol: string; extended?: string }>>;
  matrices: Record<string, Record<string, { supported: number[]; tested?: number[] }>>;
  minimum: Record<string, Record<string, number>>;
} = ${body};
`,
);
console.log(`wrote ${OUT}`);
