import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { RollbackApi, rollbackRoutes } from './actions/rollback.routes';
import { AppApi, appRoutes } from './app.routes';
import { DashboardsApi, dashboardsRoutes } from './dashboards/dashboards.routes';
import { E2eApi, e2eRoutes } from './e2e/e2e.routes';
import { LogsApi, logsRoutes } from './logs/logs.routes';
import { AcceptanceApi, acceptanceRoutes } from './modules/vulnerabilities/acceptance.routes';
import { PushApi, pushRoutes } from './push/push.routes';
import { ACTION_PERMISSIONS, knownModuleIds } from './rbac/rules';

/**
 * docs/STABILITY.md in a form a test can hold: what an app, a values file or a
 * GitOps repository out there relies on. `testing/stable-surface.json` lists every name.
 *
 * - "is gone": you removed or renamed something people use. That needs the next
 *   major version; until then keep the old name working next to the new one.
 * - "is new": add it to the list. From the next release on it is a promise.
 */
const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8');

type Kind = 'routes' | 'errorCodes' | 'modules' | 'actions' | 'helmValues' | 'environment' | 'metrics';
const stable = JSON.parse(read('agent/src/testing/stable-surface.json')) as Record<Kind, string[]>;

interface Schema {
  properties?: Record<string, Schema>;
}

function valuePaths(schema: Schema, prefix = ''): string[] {
  return Object.entries(schema.properties ?? {}).flatMap(([key, child]) =>
    child.properties ? valuePaths(child, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

/** Names in the first column of any table of a page; a row may name several. */
const tableNames = (path: string, name: RegExp) =>
  [...read(path).matchAll(/^\|([^|]+)\|/gm)]
    .flatMap((row) => [...row[1]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!))
    .filter((x) => name.test(x));

/** Every error code the agent's source names. */
function thrownCodes(): string[] {
  const files = readdirSync(__dirname, { recursive: true, encoding: 'utf8' }).filter(
    (f) => f.endsWith('.ts') && !f.endsWith('.spec.ts') && !/^(demo|testing)[\\/]/.test(f),
  );
  return files.flatMap((f) =>
    [...readFileSync(join(__dirname, f), 'utf8').matchAll(/\bcode: '([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1]!),
  );
}

/** May still change (docs/STABILITY.md): prototypes, and what only the command line in the pod uses. */
const isUncovered = (name: string) => /^backup[-_]?check([._]|$)/i.test(name) || name === 'POST /api/pair/code/banner';

const routes = [
  ...appRoutes({} as AppApi),
  ...acceptanceRoutes({} as AcceptanceApi),
  ...dashboardsRoutes({} as DashboardsApi),
  ...e2eRoutes({} as E2eApi),
  ...logsRoutes({} as LogsApi),
  ...pushRoutes({} as PushApi),
  ...rollbackRoutes({} as RollbackApi),
];

const current: Record<Kind, string[]> = {
  routes: routes.map((route) => `${route.method} ${route.path}`),
  errorCodes: [...tableNames('docs/API.md', /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/), ...thrownCodes()],
  modules: knownModuleIds(),
  actions: Object.keys(ACTION_PERMISSIONS),
  helmValues: valuePaths(JSON.parse(read('deploy/helm/kubernanny/values.schema.json')) as Schema),
  environment: tableNames('docs/CONFIGURATION.md', /^[A-Z][A-Z0-9_]+$/),
  metrics: tableNames('docs/API.md', /^kubernanny_/),
};

describe('what stays stable (docs/STABILITY.md)', () => {
  for (const kind of Object.keys(current) as Kind[]) {
    const names = [...new Set(current[kind])].filter((name) => !isUncovered(name));

    it(`${kind}: nothing is gone`, () => {
      expect(stable[kind].filter((name) => !names.includes(name))).toEqual([]);
    });

    it(`${kind}: everything new is on the list`, () => {
      expect(names.filter((name) => !stable[kind].includes(name))).toEqual([]);
    });
  }

  it('documents every error code', () => {
    const docs = read('docs/API.md') + read('docs/PROTOCOL.md');
    expect([...new Set(thrownCodes())].filter((code) => !new RegExp(`\\b${code}\\b`).test(docs))).toEqual([]);
  });
});
