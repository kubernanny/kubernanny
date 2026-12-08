import { describe, expect, it } from 'vitest';

import { buildBackups } from '../views/backups';
import {
  backupMethod,
  BARMAN_PLUGIN,
  type CnpgCluster,
  type CnpgObjectStore,
  evaluateCnpg,
  hasBackup,
  withObjectStores,
} from './cnpg.check';

const NOW = new Date('2026-12-09T08:00:00Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

/** As CNPG 1.30 reports them: with the plugin the status keeps the last backup from before the move. */
function cluster(over: { spec?: CnpgCluster['spec']; status?: CnpgCluster['status'] } = {}): CnpgCluster {
  return {
    metadata: { name: 'pg', namespace: 'shop' },
    spec: { instances: 1, ...over.spec },
    status: {
      phase: 'Cluster in healthy state',
      readyInstances: 1,
      currentPrimary: 'pg-1',
      conditions: [
        { type: 'ContinuousArchiving', status: 'True' },
        { type: 'LastBackupSucceeded', status: 'True' },
      ],
      ...over.status,
    },
  };
}
const inTree = { backup: { barmanObjectStore: { destinationPath: 's3://b/pg' } } };
const plugin = (parameters: Record<string, string> = { barmanObjectName: 'store' }) => ({
  plugins: [{ name: BARMAN_PLUGIN, enabled: true, parameters }],
});
const store = (
  window: { lastSuccessfulBackupTime?: string; lastFailedBackupTime?: string },
  { server = 'pg', namespace = 'shop' } = {},
): CnpgObjectStore => ({
  metadata: { name: 'store', namespace },
  spec: { configuration: { destinationPath: 's3://plugin/pg' } },
  status: { serverRecoveryWindow: { [server]: window } },
});
const issues = (c: CnpgCluster, stores: CnpgObjectStore[] | null) =>
  evaluateCnpg(withObjectStores([c], stores), NOW, { backupMaxAgeHours: 26 }).map((i) => [i.id, i.severity]);

describe('CNPG backups: in-tree and with the barman-cloud plugin', () => {
  it('judges a cluster with CNPG own S3 support by its status, whatever stores there are', () => {
    const fresh = cluster({ spec: inTree, status: { lastSuccessfulBackup: ago(5) } });
    const old = cluster({ spec: inTree, status: { lastSuccessfulBackup: ago(30) } });
    for (const stores of [null, [], [store({ lastSuccessfulBackupTime: ago(1) })]]) {
      expect(withObjectStores([fresh], stores)).toEqual([fresh]);
      expect(issues(fresh, stores)).toEqual([]);
      expect(issues(old, stores)).toEqual([['cnpg/shop/pg/backup', 'warning']]);
    }
  });

  it('judges a cluster with the plugin by its ObjectStore, not by the status that stopped', () => {
    const moved = cluster({ spec: plugin(), status: { lastSuccessfulBackup: ago(300) } });
    expect(issues(moved, [store({ lastSuccessfulBackupTime: ago(5) })])).toEqual([]);
    expect(issues(moved, [store({ lastSuccessfulBackupTime: ago(30) })])).toEqual([['cnpg/shop/pg/backup', 'warning']]);
    expect(issues(moved, [store({ lastSuccessfulBackupTime: ago(60) })])).toEqual([
      ['cnpg/shop/pg/backup', 'critical'],
    ]);
  });

  it('knows a cluster that never had anything but the plugin, with and without a first backup', () => {
    const only = cluster({ spec: plugin() });
    expect(issues(only, [store({ lastSuccessfulBackupTime: ago(2) })])).toEqual([]);
    expect(issues(only, [store({})])).toEqual([['cnpg/shop/pg/backup', 'warning']]);
  });

  it('keeps the last backup from before the move while the plugin has not made one', () => {
    const moved = cluster({ spec: plugin(), status: { lastSuccessfulBackup: ago(5) } });
    expect(issues(moved, [store({})])).toEqual([]);
  });

  it('warns when the newest run of the plugin failed, and not once a later one worked', () => {
    const c = cluster({ spec: plugin() });
    expect(issues(c, [store({ lastSuccessfulBackupTime: ago(20), lastFailedBackupTime: ago(3) })])).toEqual([
      ['cnpg/shop/pg/backup', 'warning'],
    ]);
    expect(issues(c, [store({ lastSuccessfulBackupTime: ago(3), lastFailedBackupTime: ago(20) })])).toEqual([]);
  });

  it('takes the server name from the parameters and only a store of the same namespace', () => {
    const named = cluster({ spec: plugin({ barmanObjectName: 'store', serverName: 'pg-v2' }) });
    expect(issues(named, [store({ lastSuccessfulBackupTime: ago(2) }, { server: 'pg-v2' })])).toEqual([]);
    expect(issues(named, [store({ lastSuccessfulBackupTime: ago(2) })])).toHaveLength(1);
    const c = cluster({ spec: plugin() });
    expect(issues(c, [store({ lastSuccessfulBackupTime: ago(2) }, { namespace: 'other' })])).toHaveLength(1);
  });

  it('falls back to the status when the stores cannot be read (a chart older than the agent)', () => {
    expect(issues(cluster({ spec: plugin(), status: { lastSuccessfulBackup: ago(30) } }), null)).toEqual([
      ['cnpg/shop/pg/backup', 'warning'],
    ]);
  });

  it('does not count a plugin that is switched off', () => {
    const off = cluster({ spec: { plugins: [{ name: BARMAN_PLUGIN, enabled: false }] } });
    expect(hasBackup(off)).toBe(false);
    expect(backupMethod(off)).toEqual({});
  });

  it('starts a backup with the method of the cluster', () => {
    expect(backupMethod(cluster({ spec: inTree }))).toEqual({});
    expect(backupMethod(cluster({ spec: plugin() }))).toEqual({
      method: 'plugin',
      pluginConfiguration: { name: BARMAN_PLUGIN },
    });
    // Both configured: CNPG's own still works and is the default.
    expect(backupMethod(cluster({ spec: { ...inTree, ...plugin() } }))).toEqual({});
  });

  it('shows both in the backups view, each with its own destination', () => {
    const a = cluster({ spec: inTree, status: { lastSuccessfulBackup: ago(5) } });
    const b = { ...cluster({ spec: plugin() }), metadata: { name: 'pg2', namespace: 'shop' } };
    const cnpgClusters = withObjectStores([a, b], [store({ lastSuccessfulBackupTime: ago(4) }, { server: 'pg2' })]);
    const rows = buildBackups({ cnpgClusters }, NOW, 26).rows.filter((r) => r.kind === 'cnpg');
    expect(rows.map((r) => [r.id, r.state, r.lastSuccess, r.target])).toEqual(
      expect.arrayContaining([
        ['cnpg/shop/pg', 'ok', ago(5), { type: 's3', location: 's3://b/pg' }],
        ['cnpg/shop/pg2', 'ok', ago(4), { type: 's3', location: 's3://plugin/pg' }],
      ]),
    );
  });
});
