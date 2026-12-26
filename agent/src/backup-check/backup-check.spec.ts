import { describe, expect, it } from 'vitest';

import { KubeError } from '../kube/kube-client';
import { BackupCheckModule, backupCheckState, BackupCheckView, evaluateBackupChecks } from './backup-check.check';
import { loadBackupCheckConfig, mergeStatus, parseTargets } from './backup-check.service';
import { judgeCatalog, parseCatalog } from './catalog';
import {
  archives,
  backupSource,
  CnpgClusterLike,
  END_MARKER,
  LABEL_MANAGED,
  MANAGED_BY,
  parseVerifyLog,
  recoveryCluster,
  recoveryProgress,
  refuseTarget,
  RestoreCheckResult,
  RestoreTarget,
  sizeGi,
  verifyJob,
  verifyScript,
} from './plan';
import { reasonInLog, RestoreKube, runCatalogCheck, runRestoreCheck, withoutCredentials } from './runner';
import { BackupCheckStatus, dueChecks, inWindow, minuteOfDay } from './schedule';

const SANDBOX = 'kubernanny-restore-test';
const TARGET: RestoreTarget = { namespace: 'shop', cluster: 'shop-db', objectStore: 'store' };
const SOURCE: CnpgClusterLike = {
  metadata: { name: 'shop-db', namespace: 'shop', uid: 'src-uid' },
  spec: {
    imageName: 'ghcr.io/cloudnative-pg/postgresql:18',
    storage: { size: '5Gi', storageClass: 'longhorn' },
    plugins: [
      {
        name: 'barman-cloud.cloudnative-pg.io',
        isWALArchiver: true,
        parameters: { barmanObjectName: 'store', serverName: 'shop-db-v2' },
      },
    ],
  },
  status: { phase: 'Cluster in healthy state', lastSuccessfulBackup: '2026-12-01T02:00:00Z' },
};

interface Obj {
  metadata: {
    name: string;
    namespace?: string;
    uid?: string;
    labels?: Record<string, string>;
    creationTimestamp?: string;
  };
  [k: string]: unknown;
}

/**
 * A small API server: objects by path, CNPG and the Job controller played by
 * `tick()` on every get. Records every write so the tests can say where the
 * check wrote.
 */
class FakeApi implements RestoreKube {
  readonly objects = new Map<string, Obj>();
  readonly writes: { verb: string; path: string }[] = [];
  readonly created: Obj[] = [];
  /** Gets of the recovery cluster before it reports healthy; Infinity = never. */
  readyAfter = 2;
  /** What the verify pod prints. */
  verifyLog = `${JSON.stringify({ db: 'shop', tables: 2, rows: 6200, bytes: 9_000_000 })}\n${END_MARKER}\n`;
  /** Deleting a Cluster leaves its PVC behind (a stuck finalizer). */
  stuckPvc = false;
  /** Every job fails, its pod with this status. */
  failJobs?: unknown;
  private polls = 0;
  private uid = 0;

  constructor() {
    this.objects.set('/apis/postgresql.cnpg.io/v1/namespaces/shop/clusters/shop-db', SOURCE as Obj);
  }

  private notFound(path: string): never {
    throw new KubeError(404, `${path} not found`);
  }

  private tick(): void {
    for (const [path, o] of this.objects) {
      if (path.includes(`/namespaces/${SANDBOX}/clusters/`) && ++this.polls > this.readyAfter) {
        (o as CnpgClusterLike).status = {
          phase: 'Cluster in healthy state',
          readyInstances: 1,
          conditions: [{ type: 'Ready', status: 'True' }],
        };
      }
      if (
        path.includes(`/namespaces/${SANDBOX}/jobs/`) &&
        !(o.status as { succeeded?: number } | undefined)?.succeeded
      ) {
        o.status = this.failJobs
          ? {
              conditions: [{ type: 'Failed', status: 'True', message: 'Job has reached the specified backoff limit' }],
            }
          : { succeeded: 1 };
        const pod = `${o.metadata.name}-abcde`;
        this.objects.set(`/api/v1/namespaces/${SANDBOX}/pods/${pod}`, {
          metadata: {
            name: pod,
            labels: { ...o.metadata.labels, 'job-name': o.metadata.name },
            creationTimestamp: '2026-12-02T10:00:00Z',
          },
          ...(this.failJobs ? { status: this.failJobs } : {}),
        });
      }
    }
  }

  get<T>(path: string): Promise<T> {
    this.tick();
    const o = this.objects.get(path);
    return o ? Promise.resolve(o as T) : this.notFound(path);
  }

  list<T>(path: string): Promise<T[] | null> {
    const [base, query] = path.split('?');
    const wanted = decodeURIComponent(new URLSearchParams(query).get('labelSelector') ?? '')
      .split(',')
      .filter(Boolean)
      .map((kv) => kv.split('='));
    const items = [...this.objects.entries()]
      .filter(([p]) => p.startsWith(`${base}/`) && !p.slice(base.length + 1).includes('/'))
      .map(([, o]) => o)
      .filter((o) => wanted.every(([k, v]) => o.metadata.labels?.[k] === v));
    return Promise.resolve(items as T[]);
  }

  create(path: string, body: unknown): Promise<void> {
    this.writes.push({ verb: 'create', path });
    const o = structuredClone(body) as Obj;
    o.metadata.uid = `uid-${++this.uid}`;
    this.objects.set(`${path}/${o.metadata.name}`, o);
    this.created.push(o);
    if (path.endsWith('/clusters')) {
      // CNPG makes the instance pod and its volume, labelled through inheritedMetadata.
      const labels = (o.spec as { inheritedMetadata: { labels: Record<string, string> } }).inheritedMetadata.labels;
      const ns = `/api/v1/namespaces/${SANDBOX}`;
      this.objects.set(`${ns}/pods/${o.metadata.name}-1`, { metadata: { name: `${o.metadata.name}-1`, labels } });
      this.objects.set(`${ns}/persistentvolumeclaims/${o.metadata.name}-1`, {
        metadata: { name: `${o.metadata.name}-1`, labels },
      });
    }
    return Promise.resolve();
  }

  delete(path: string): Promise<void> {
    this.writes.push({ verb: 'delete', path });
    if (!this.objects.delete(path)) {
      return this.notFound(path);
    }
    const name = path.split('/').pop()!;
    // Garbage collection: what the cluster or job owns goes with it.
    for (const p of [...this.objects.keys()]) {
      if (p.includes(`/namespaces/${SANDBOX}/`) && p.split('/').pop()!.startsWith(name)) {
        if (this.stuckPvc && p.includes('/persistentvolumeclaims/')) {
          continue;
        }
        this.objects.delete(p);
      }
    }
    return Promise.resolve();
  }

  /** What the catalog job prints (barman-cloud-backup-list --format json). */
  catalogLog = `${JSON.stringify({
    backups_list: [
      { backup_id: '20261130T020000', status: 'DONE', end_time: 'Mon Nov 30 02:04:11 2026' },
      { backup_id: '20261201T020000', status: 'DONE', end_time: 'Tue Dec  1 02:04:09 2026' },
      { backup_id: '20261202T020000', status: 'FAILED', end_time: 'Wed Dec  2 02:01:00 2026' },
    ],
  })}\n`;

  text(path: string): Promise<string> {
    if (path.includes('/pods/kn-cat-')) {
      return Promise.resolve(this.catalogLog);
    }
    return path.includes('-verify-') ? Promise.resolve(this.verifyLog) : this.notFound(path);
  }

  /** Everything the check made that is still there. */
  leftovers(): string[] {
    return [...this.objects.entries()]
      .filter(([, o]) => o.metadata.labels?.[LABEL_MANAGED] === MANAGED_BY)
      .map(([p]) => p);
  }
}

function clock(start = Date.parse('2026-12-02T10:00:00Z')) {
  let t = start;
  return { now: () => new Date(t), sleep: (ms: number) => ((t += ms), Promise.resolve()) };
}

async function run(api: FakeApi, target = TARGET, timeoutMs = 30 * 60_000): Promise<RestoreCheckResult> {
  return runRestoreCheck(api, target, {
    sandbox: SANDBOX,
    timeoutMs,
    pollMs: 10_000,
    cleanupTimeoutMs: 60_000,
    ...clock(),
  });
}

describe('restore check: the plan', () => {
  it('restores into the sandbox from the source object store, with nothing that could archive', () => {
    const c = recoveryCluster('abc', TARGET, SOURCE, SANDBOX) as {
      metadata: { namespace: string; labels: Record<string, string> };
      spec: Record<string, unknown>;
    };
    expect(c.metadata.namespace).toBe(SANDBOX);
    expect(c.metadata.labels[LABEL_MANAGED]).toBe(MANAGED_BY);
    expect(c.spec.instances).toBe(1);
    expect(c.spec.imageName).toBe(SOURCE.spec!.imageName);
    expect(c.spec.storage).toEqual({ size: '5Gi', storageClass: 'longhorn' });
    expect(c.spec.externalClusters).toEqual([
      {
        name: 'origin',
        plugin: {
          name: 'barman-cloud.cloudnative-pg.io',
          parameters: { barmanObjectName: 'store', serverName: 'shop-db-v2' },
        },
      },
    ]);
    expect(c.spec.backup).toBeUndefined();
    expect(c.spec.plugins).toBeUndefined();
    expect(archives(c)).toBe(false);
  });

  it('would notice a recovery cluster that archives', () => {
    expect(archives({ spec: { plugins: [{ name: 'barman-cloud.cloudnative-pg.io', isWALArchiver: true }] } })).toBe(
      true,
    );
    expect(archives({ spec: { backup: { barmanObjectStore: {} } } })).toBe(true);
  });

  it('refuses a source in the sandbox, a missing source and one of its own clusters', () => {
    expect(refuseTarget({ ...TARGET, namespace: SANDBOX }, SANDBOX, SOURCE)).toContain('namespace of its own');
    expect(refuseTarget(TARGET, SANDBOX, null)).toContain('does not exist');
    expect(
      refuseTarget(TARGET, SANDBOX, {
        ...SOURCE,
        metadata: { ...SOURCE.metadata, labels: { [LABEL_MANAGED]: MANAGED_BY } },
      }),
    ).toContain('restore check cluster itself');
    expect(refuseTarget(TARGET, SANDBOX, SOURCE)).toBeNull();
  });

  it('waits for healthy and Ready, and gives up on an unrecoverable cluster', () => {
    expect(recoveryProgress(null)).toEqual({ state: 'waiting', phase: 'created' });
    expect(recoveryProgress({ metadata: { name: 'x' }, status: { phase: 'Setting up primary' } })).toEqual({
      state: 'waiting',
      phase: 'Setting up primary',
    });
    expect(
      recoveryProgress({
        metadata: { name: 'x' },
        status: {
          phase: 'Cluster in healthy state',
          readyInstances: 1,
          conditions: [{ type: 'Ready', status: 'True' }],
        },
      }),
    ).toEqual({ state: 'ready' });
    expect(
      recoveryProgress({
        metadata: { name: 'x' },
        status: { phase: 'Cluster is unrecoverable and needs manual intervention' },
      }).state,
    ).toBe('failed');
  });

  it('verifies with the superuser Secret through the kubelet, owned by the recovery cluster', () => {
    const job = verifyJob('abc', TARGET, { uid: 'u1', image: 'pg:18' }, SANDBOX) as {
      metadata: { namespace: string; ownerReferences: { uid: string; kind: string }[] };
      spec: {
        template: { spec: { automountServiceAccountToken: boolean; containers: { image: string; env: unknown[] }[] } };
      };
    };
    expect(job.metadata.namespace).toBe(SANDBOX);
    expect(job.metadata.ownerReferences[0]).toMatchObject({ kind: 'Cluster', uid: 'u1' });
    const pod = job.spec.template.spec;
    expect(pod.automountServiceAccountToken).toBe(false);
    expect(pod.containers[0].image).toBe('pg:18');
    expect(pod.containers[0].env).toContainEqual({
      name: 'PGPASSWORD',
      valueFrom: { secretKeyRef: { name: 'kn-rc-abc-superuser', key: 'password' } },
    });
  });

  it('quotes the freshness query for the shell', () => {
    const script = verifyScript({
      ...TARGET,
      freshness: { database: "o'shop", sql: "select max(at) from t where k = 'x';" },
    });
    expect(script).toContain(`psql -v VERBOSITY=sqlstate -At -d 'o'"'"'shop' -c`);
    expect(script).toContain(`k = '"'"'x'"'"'`);
    expect(script.trim().endsWith(END_MARKER)).toBe(true);
  });

  it('reads the verify log and only trusts it with the end marker', () => {
    const log = `NOTICE: something\n{"db":"shop","tables":3,"rows":120,"bytes":800}\n{"freshness":"2026-12-02T01:00:00+00:00"}\n${END_MARKER}\n`;
    expect(parseVerifyLog(log)).toEqual({
      databases: [{ db: 'shop', tables: 3, rows: 120, bytes: 800 }],
      freshness: '2026-12-02T01:00:00.000Z',
      complete: true,
    });
    expect(parseVerifyLog('{"db":"shop","tables":3}').complete).toBe(false);
  });
});

describe('restore check: a run', () => {
  it('restores, verifies and leaves nothing behind', async () => {
    const api = new FakeApi();
    const result = await run(api);
    expect(result).toMatchObject({ ok: true, stage: 'done', target: 'shop/shop-db', leftovers: [] });
    expect(result.databases).toEqual([{ db: 'shop', tables: 2, rows: 6200, bytes: 9_000_000 }]);
    expect(result.sourceLastBackup).toBe('2026-12-01T02:00:00Z');
    expect(result.restoreSeconds).toBeGreaterThan(0);
    expect(api.leftovers()).toEqual([]);
  });

  it("compares with the plugin's own record of the last backup, the Cluster's status stops with it", async () => {
    const api = new FakeApi();
    api.objects.set('/apis/barmancloud.cnpg.io/v1/namespaces/shop/objectstores/store', {
      metadata: { name: 'store', namespace: 'shop' },
      status: { serverRecoveryWindow: { 'shop-db-v2': { lastSuccessfulBackupTime: '2026-12-02T02:00:00Z' } } },
    });
    expect((await run(api)).sourceLastBackup).toBe('2026-12-02T02:00:00Z');
  });

  it('writes only into the sandbox and never touches the source', async () => {
    const api = new FakeApi();
    await run(api);
    expect(api.writes.length).toBeGreaterThan(0);
    for (const w of api.writes) {
      expect(w.path).toContain(`/namespaces/${SANDBOX}/`);
    }
    expect(api.objects.get('/apis/postgresql.cnpg.io/v1/namespaces/shop/clusters/shop-db')).toBe(SOURCE);
  });

  it('cleans up when the restore never gets ready', async () => {
    const api = new FakeApi();
    api.readyAfter = Infinity;
    const result = await run(api, TARGET, 5 * 60_000);
    expect(result).toMatchObject({ ok: false, stage: 'restore', leftovers: [] });
    expect(result.error).toContain('not ready within 5 min');
    expect(api.leftovers()).toEqual([]);
  });

  it('fails a restore without tables, and still cleans up', async () => {
    const api = new FakeApi();
    api.verifyLog = `${JSON.stringify({ db: 'app', tables: 0, rows: 0, bytes: 7_000_000 })}\n${END_MARKER}\n`;
    const result = await run(api);
    expect(result).toMatchObject({ ok: false, stage: 'verify', error: 'the restored databases contain no tables' });
    expect(api.leftovers()).toEqual([]);
  });

  it('reports what it could not remove, and that is a failure', async () => {
    const api = new FakeApi();
    api.stuckPvc = true;
    const result = await run(api);
    expect(result.ok).toBe(false);
    expect(result.leftovers).toEqual([expect.stringMatching(/^PersistentVolumeClaim\/kn-rc-/)]);
    expect(result.error).toContain('left behind');
  });

  it('refuses without creating anything', async () => {
    const api = new FakeApi();
    const result = await run(api, { ...TARGET, cluster: 'missing' });
    expect(result).toMatchObject({ ok: false, stage: 'refused' });
    expect(api.writes).toEqual([]);
  });
});

describe('restore check: settings and status', () => {
  it('is off unless switched on', () => {
    expect(loadBackupCheckConfig({}).enabled).toBe(false);
    const on = loadBackupCheckConfig({ BACKUP_CHECK: 'on', BACKUP_CHECK_TARGETS: JSON.stringify([TARGET]) });
    expect(on).toMatchObject({
      enabled: true,
      sandbox: SANDBOX,
      timeoutMinutes: 60,
      maxBackupAgeHours: 26,
      targets: [TARGET],
    });
  });

  it('refuses malformed targets and a target in the sandbox', () => {
    expect(() => parseTargets('[{"namespace":"shop"}]')).toThrow(/needs namespace and cluster/);
    expect(() => parseTargets(JSON.stringify([{ ...TARGET, window: '1-5' }]))).toThrow(/window/);
    expect(() => parseTargets(JSON.stringify([{ ...TARGET, restore: { recoverTo: 'yesterday' } }]))).toThrow(
      /recoverTo/,
    );
    expect(() => parseTargets(JSON.stringify([{ ...TARGET, catalog: { intervalHours: 0 } }]))).toThrow(/intervalHours/);
    expect(() => parseTargets('nope')).toThrow(/not valid JSON/);
    expect(() =>
      loadBackupCheckConfig({
        BACKUP_CHECK: 'on',
        BACKUP_CHECK_TARGETS: JSON.stringify([{ ...TARGET, namespace: SANDBOX }]),
      }),
    ).toThrow(/sandbox/);
  });

  it('keeps the last success when a later check fails', () => {
    const ok = { kind: 'restore', target: 'shop/shop-db', ok: true, runId: 'a' } as RestoreCheckResult;
    const bad = { kind: 'restore', target: 'shop/shop-db', ok: false, runId: 'b' } as RestoreCheckResult;
    const cat = { kind: 'catalog', target: 'shop/shop-db', ok: true, runId: 'c' } as RestoreCheckResult;
    const status = mergeStatus(mergeStatus(mergeStatus(null, ok), bad), cat);
    expect(status.targets['shop/shop-db']).toEqual({
      restore: { last: bad, lastSuccess: ok },
      catalog: { last: cat, lastSuccess: cat },
    });
  });
});

/** Like pantrist-api in the maintainer's cluster: in-tree barmanObjectStore, own image, max_connections 200. */
const IN_TREE: CnpgClusterLike = {
  metadata: { name: 'api-pg', namespace: 'default', uid: 'u-api' },
  spec: {
    imageName: 'ghcr.io/example/cnpg-postgis:18-system-trixie',
    imagePullSecrets: [{ name: 'ghcr-login-secret' }],
    storage: { size: '50Gi', storageClass: 'local-path' },
    postgresql: { parameters: { max_connections: '200', shared_buffers: '1GB', wal_compression: 'on' } },
    backup: {
      barmanObjectStore: {
        destinationPath: 's3://backups/cnpg/api/',
        endpointURL: 'https://s3.example.com',
        s3Credentials: {
          accessKeyId: { name: 'api-secret', key: 'S3_ACCESS_KEY_ID' },
          secretAccessKey: { name: 'api-secret', key: 'S3_SECRET_ACCESS_KEY' },
        },
      },
    },
  },
  status: { phase: 'Cluster in healthy state', lastSuccessfulBackup: '2026-12-01T02:04:09Z' },
};
const IN_TREE_TARGET: RestoreTarget = {
  namespace: 'default',
  cluster: 'api-pg',
  credentialsSecret: 'api-backup-readonly',
};

describe('restore check: in-tree object store', () => {
  it('restores from the source store with the sandbox Secret, its image, pull secret and replay parameters', () => {
    const c = recoveryCluster('abc', IN_TREE_TARGET, IN_TREE, SANDBOX) as { spec: Record<string, unknown> };
    expect(c.spec.externalClusters).toEqual([
      {
        name: 'origin',
        barmanObjectStore: {
          destinationPath: 's3://backups/cnpg/api/',
          endpointURL: 'https://s3.example.com',
          serverName: 'api-pg',
          s3Credentials: {
            accessKeyId: { name: 'api-backup-readonly', key: 'S3_ACCESS_KEY_ID' },
            secretAccessKey: { name: 'api-backup-readonly', key: 'S3_SECRET_ACCESS_KEY' },
          },
        },
      },
    ]);
    expect(c.spec.imagePullSecrets).toEqual([{ name: 'ghcr-login-secret' }]);
    // Only what WAL replay needs; shared_buffers stays at the default so the restore stays small.
    expect(c.spec.postgresql).toEqual({ parameters: { max_connections: '200' } });
    expect(c.spec.backup).toBeUndefined();
    expect(archives(c)).toBe(false);
  });

  it('takes image, pull secrets and resources from the target when it names them', () => {
    const c = recoveryCluster(
      'abc',
      {
        ...IN_TREE_TARGET,
        image: 'pg:own',
        imagePullSecrets: ['sandbox-pull'],
        restore: { resources: { limits: { memory: '6Gi' } } },
      },
      IN_TREE,
      SANDBOX,
    ) as { spec: Record<string, unknown> };
    expect(c.spec.imageName).toBe('pg:own');
    expect(c.spec.imagePullSecrets).toEqual([{ name: 'sandbox-pull' }]);
    expect(c.spec.resources).toEqual({ limits: { memory: '6Gi' } });
  });

  it('restores only to the end of the newest base backup when asked to', () => {
    const c = recoveryCluster(
      'abc',
      { ...IN_TREE_TARGET, restore: { recoverTo: 'backup-end' } },
      IN_TREE,
      SANDBOX,
      '20261201T020000',
    ) as {
      spec: { bootstrap: { recovery: Record<string, unknown> } };
    };
    expect(c.spec.bootstrap.recovery.recoveryTarget).toEqual({ backupID: '20261201T020000', targetImmediate: true });
  });

  it('says why a source cannot be reached', () => {
    expect(backupSource({ namespace: 'shop', cluster: 'shop-db' }, SOURCE)).toContain('name an ObjectStore');
    expect(backupSource(TARGET, SOURCE)).toMatchObject({ kind: 'plugin', serverName: 'shop-db-v2' });
    expect(backupSource({ namespace: 'a', cluster: 'b' }, { metadata: { name: 'b' } })).toContain(
      'no object store backup',
    );
    expect(
      backupSource(IN_TREE_TARGET, {
        ...IN_TREE,
        spec: { backup: { barmanObjectStore: { destinationPath: 'https://x', azureCredentials: {} } } },
      }),
    ).toContain('only S3');
  });

  it('skips the restore of a source above maxSizeGi without creating anything', async () => {
    const api = new FakeApi();
    api.objects.set('/apis/postgresql.cnpg.io/v1/namespaces/default/clusters/api-pg', IN_TREE as Obj);
    const result = await run(api, { ...IN_TREE_TARGET, restore: { maxSizeGi: 20 } });
    expect(result).toMatchObject({ ok: false, stage: 'skipped' });
    expect(result.error).toContain('50 GiB');
    expect(api.writes).toEqual([]);
  });

  it('reads Kubernetes sizes', () => {
    expect(sizeGi('50Gi')).toBe(50);
    expect(sizeGi('512Mi')).toBe(0.5);
    expect(sizeGi('1Ti')).toBe(1024);
    expect(Math.round(sizeGi('20G'))).toBe(19);
    expect(sizeGi('lots')).toBeNaN();
  });
});

describe('restore check: catalog', () => {
  const NOW = new Date('2026-12-02T10:00:00Z');

  it('reads barman-cloud-backup-list and treats zoneless times as UTC', () => {
    const backups = parseCatalog(new FakeApi().catalogLog);
    expect(backups).toEqual([
      { id: '20261130T020000', status: 'DONE', endedAt: '2026-11-30T02:04:11.000Z' },
      { id: '20261201T020000', status: 'DONE', endedAt: '2026-12-01T02:04:09.000Z' },
      { id: '20261202T020000', status: 'FAILED', endedAt: '2026-12-02T02:01:00.000Z' },
    ]);
    expect(parseCatalog('{"backups_list": []}')).toEqual([]);
  });

  it('judges the newest completed backup, its age and whether CNPG agrees', () => {
    const backups = parseCatalog(new FakeApi().catalogLog)!;
    expect(judgeCatalog(backups, NOW, 48, '2026-12-01T02:04:09Z')).toMatchObject({
      ok: true,
      count: 2,
      newest: { id: '20261201T020000', ageHours: 31.9 },
    });
    // 32 h with the CNPG module's 26 h limit:
    expect(judgeCatalog(backups, NOW, 26).error).toContain('31.9 h old (limit 26 h)');
    expect(judgeCatalog(backups, NOW, 48, '2026-12-02T02:05:00Z').error).toContain('CNPG reports a backup');
    expect(judgeCatalog([], NOW, 26).error).toBe('no completed backup in the object store');
  });

  it('runs as a job with the sandbox Secret, the source image and pull secret, and cleans up', async () => {
    const api = new FakeApi();
    api.objects.set('/apis/postgresql.cnpg.io/v1/namespaces/default/clusters/api-pg', IN_TREE as Obj);
    const result = await runCatalogCheck(api, IN_TREE_TARGET, {
      sandbox: SANDBOX,
      timeoutMs: 5 * 60_000,
      pollMs: 1000,
      barmanImage: 'sidecar',
      maxAgeHours: 48,
      ...clock(Date.parse('2026-12-02T10:00:00Z')),
    });
    expect(result).toMatchObject({ kind: 'catalog', ok: true, stage: 'done', backupCount: 2, leftovers: [] });
    expect(result.newestBackup?.id).toBe('20261201T020000');
    const job = api.created.find((o) => o.metadata.name.startsWith('kn-cat-')) as unknown as {
      spec: {
        template: {
          spec: { imagePullSecrets: unknown; containers: { image: string; env: unknown[]; command: string[] }[] };
        };
      };
    };
    const pod = job.spec.template.spec;
    expect(pod.containers[0].image).toBe(IN_TREE.spec!.imageName);
    expect(pod.imagePullSecrets).toEqual([{ name: 'ghcr-login-secret' }]);
    expect(pod.containers[0].env).toContainEqual({
      name: 'AWS_ACCESS_KEY_ID',
      valueFrom: { secretKeyRef: { name: 'api-backup-readonly', key: 'S3_ACCESS_KEY_ID' } },
    });
    expect(pod.containers[0].command.slice(-4)).toEqual([
      '--endpoint-url',
      'https://s3.example.com',
      's3://backups/cnpg/api/',
      'api-pg',
    ]);
    for (const w of api.writes) {
      expect(w.path).toContain(`/namespaces/${SANDBOX}/`);
    }
    expect(api.leftovers()).toEqual([]);
  });

  it('reads a plugin source through the ObjectStore in the sandbox, with the sidecar image', async () => {
    const api = new FakeApi();
    api.objects.set(`/apis/barmancloud.cnpg.io/v1/namespaces/${SANDBOX}/objectstores/store`, {
      metadata: { name: 'store' },
      spec: {
        configuration: {
          destinationPath: 's3://backups/shop/',
          s3Credentials: { accessKeyId: { name: 'ro', key: 'id' }, secretAccessKey: { name: 'ro', key: 'key' } },
        },
      },
    });
    const result = await runCatalogCheck(api, TARGET, {
      sandbox: SANDBOX,
      timeoutMs: 5 * 60_000,
      pollMs: 1000,
      barmanImage: 'sidecar:1',
      maxAgeHours: 48,
      ...clock(),
    });
    expect(result.ok).toBe(true);
    const job = api.created.find((o) => o.metadata.name.startsWith('kn-cat-')) as unknown as {
      spec: { template: { spec: { containers: { image: string; command: string[] }[] } } };
    };
    expect(job.spec.template.spec.containers[0].image).toBe('sidecar:1');
    // The plugin's image has no shell: the command itself, not `sh -c`.
    const command = job.spec.template.spec.containers[0].command;
    expect(command[0]).toBe('barman-cloud-backup-list');
    expect(command.slice(-2)).toEqual(['s3://backups/shop/', 'shop-db-v2']);
  });

  it('takes a list that was cut off for no list', () => {
    const log = new FakeApi().catalogLog;
    expect(parseCatalog(log.slice(0, log.lastIndexOf('{')))).toBeNull();
    expect(parseCatalog('')).toBeNull();
  });

  const failing = async (status: unknown, podLog = ''): Promise<string | undefined> => {
    const api = new FakeApi();
    api.objects.set('/apis/postgresql.cnpg.io/v1/namespaces/default/clusters/api-pg', IN_TREE as Obj);
    api.failJobs = status;
    api.catalogLog = podLog;
    const result = await runCatalogCheck(api, IN_TREE_TARGET, {
      sandbox: SANDBOX,
      timeoutMs: 5 * 60_000,
      pollMs: 1000,
      barmanImage: 'sidecar',
      maxAgeHours: 48,
      ...clock(),
    });
    expect(result).toMatchObject({ ok: false, leftovers: [] });
    return result.error;
  };

  it('names what the failed container logged', async () => {
    const error = await failing(
      { containerStatuses: [{ name: 'catalog', state: { terminated: { exitCode: 4, reason: 'Error' } } }] },
      'connecting\n2026-12-02 10:00:00,000 [1] ERROR: InvalidAccessKeyId\nbye\n',
    );
    expect(error).toContain('catalog: 2026-12-02 10:00:00,000 [1] ERROR: InvalidAccessKeyId');
  });

  it('names what kept the container from starting, and not that it is still starting', async () => {
    expect(
      await failing({
        containerStatuses: [{ name: 'catalog', state: { waiting: { reason: 'ErrImagePull', message: 'not found' } } }],
      }),
    ).toContain('catalog: ErrImagePull: not found');
    expect(
      await failing({ containerStatuses: [{ name: 'catalog', state: { waiting: { reason: 'ContainerCreating' } } }] }),
    ).toContain('backoff limit');
  });

  it('reads the reason out of CNPG and barman logs', () => {
    expect(
      reasonInLog(
        '{"level":"error","msg":"Error while restoring a backup","error":"no target backup found"}\n{"level":"info","msg":"stopping"}',
      ),
    ).toBe('Error while restoring a backup: no target backup found');
    expect(reasonInLog('one\ntwo\n')).toBe('two');
    expect(reasonInLog('')).toBeUndefined();
    expect(reasonInLog('ERROR: cannot reach https://user:secret@s3.example.com/backups')).toBe(
      'ERROR: cannot reach https://…@s3.example.com/backups',
    );
  });

  it('leaves credentials out, whatever characters they hold', () => {
    expect(withoutCredentials('GET https://me:a/b@c@s3.example.com/x failed')).toBe(
      'GET https://…@s3.example.com/x failed',
    );
    expect(withoutCredentials('PUT https://acc.blob.example/x?sv=1&sig=abc failed')).toBe(
      'PUT https://acc.blob.example/x?… failed',
    );
    expect(withoutCredentials('https://s3/x?mail=a@b.example&X-Amz-Signature=abc')).toBe('https://…@b.example?…');
    expect(withoutCredentials('url: /bucket/obj?X-Amz-Signature=abc')).toBe('url: /bucket/obj?…');
    expect(withoutCredentials('https://s3/x?token /x?sig%3Dabc')).toBe('https://s3/x?… /x?…');
    expect(withoutCredentials('really? user@example.com')).toBe('really? user@example.com');
  });

  it('cuts a huge line before it looks at it, and drops the word the cut went through', () => {
    const started = Date.now();
    for (const part of ['?key', '://', '@', 'x']) {
      expect(withoutCredentials(part.repeat(100_000)).length).toBeLessThan(4200);
    }
    expect(Date.now() - started).toBeLessThan(500);
    expect(withoutCredentials(`${'a '.repeat(2040)}https://me:${'s'.repeat(50)}@host/`)).not.toContain('me:');
  });

  it('has psql report errors as codes, whose text could quote a value of the database', () => {
    const script = verifyScript({ ...TARGET, freshness: { database: 'shop', sql: 'select 1' } });
    expect(script.match(/psql /g)).toHaveLength(3);
    expect(script.match(/psql -v VERBOSITY=sqlstate /g)).toHaveLength(3);
  });

  it('refuses a plugin source whose ObjectStore is missing in the sandbox', async () => {
    const api = new FakeApi();
    const result = await runCatalogCheck(api, TARGET, {
      sandbox: SANDBOX,
      timeoutMs: 60_000,
      barmanImage: 'sidecar',
      maxAgeHours: 26,
      ...clock(),
    });
    expect(result).toMatchObject({ ok: false, stage: 'refused' });
    expect(api.writes).toEqual([]);
  });
});

describe('restore check: schedule', () => {
  const at = (iso: string) => new Date(iso);

  it('opens windows in the agent time zone, also across midnight', () => {
    expect(minuteOfDay(at('2026-12-02T23:30:00Z'), 'Europe/Berlin')).toBe(30);
    expect(inWindow('22:00-04:00', at('2026-12-02T23:30:00Z'), 'Europe/Berlin')).toBe(true);
    expect(inWindow('22:00-04:00', at('2026-12-02T12:00:00Z'), 'Europe/Berlin')).toBe(false);
    expect(inWindow('10:00-14:00', at('2026-12-02T10:30:00Z'))).toBe(true);
    expect(inWindow(undefined, at('2026-12-02T10:30:00Z'))).toBe(true);
  });

  it('runs the catalog daily and the restore weekly by default, each kind on its own clock', () => {
    const now = at('2026-12-02T10:00:00Z');
    expect(dueChecks([TARGET], null, now).map((d) => d.kind)).toEqual(['catalog', 'restore']);
    const status = {
      v: 1 as const,
      targets: {
        'shop/shop-db': {
          catalog: { last: { startedAt: '2026-12-01T12:00:00Z' } as RestoreCheckResult },
          restore: { last: { startedAt: '2026-11-28T10:00:00Z' } as RestoreCheckResult },
        },
      },
    };
    // Catalog 22 h ago: not yet. Restore 4 days ago: not yet.
    expect(dueChecks([TARGET], status, now)).toEqual([]);
    expect(dueChecks([TARGET], status, at('2026-12-05T10:00:00Z')).map((d) => d.kind)).toEqual(['catalog', 'restore']);
  });

  it('honours per-target intervals, switched-off kinds and the window', () => {
    const now = at('2026-12-02T10:00:00Z');
    const targets: RestoreTarget[] = [
      { ...TARGET, cluster: 'small', restore: { intervalHours: 24 } },
      { ...TARGET, cluster: 'big', restore: false, catalog: { intervalHours: 6 } },
      { ...TARGET, cluster: 'night', window: '01:00-05:00' },
    ];
    expect(dueChecks(targets, null, now).map((d) => `${d.target.cluster}:${d.kind}`)).toEqual([
      'small:catalog',
      'big:catalog',
      'small:restore',
    ]);
  });
});

describe('backup check: the module', () => {
  const NOW = new Date('2026-12-09T12:00:00Z');
  const result = (over: Partial<RestoreCheckResult>): RestoreCheckResult => ({
    kind: 'restore',
    target: 'shop/shop-db',
    runId: 'r',
    startedAt: '2026-12-08T10:00:00Z',
    finishedAt: '2026-12-08T10:12:00Z',
    durationSeconds: 720,
    ok: true,
    stage: 'done',
    leftovers: [],
    databases: [{ db: 'shop', tables: 2, rows: 6200, bytes: 9_000_000 }],
    ...over,
  });
  const view = (perTarget: BackupCheckStatus['targets'][string], successHint = false): BackupCheckView => ({
    targets: [TARGET],
    status: { v: 1, targets: { 'shop/shop-db': perTarget } },
    successHint,
  });
  const ids = (issues: { id: string; severity: string }[]) => issues.map((i) => `${i.id}:${i.severity}`);

  it('says nothing while all is well, and a hint per target only when asked', () => {
    const ok = result({});
    expect(evaluateBackupChecks(view({ restore: { last: ok, lastSuccess: ok } }), NOW)).toEqual([]);
    expect(ids(evaluateBackupChecks(view({ restore: { last: ok, lastSuccess: ok } }, true), NOW))).toEqual([
      'backup-check/shop/shop-db/restore-ok:info',
    ]);
  });

  it('makes a failed restore critical: a backup that does not restore is data at risk', () => {
    const ok = result({});
    const bad = result({ ok: false, stage: 'verify', error: 'the restored databases contain no tables' });
    const issues = evaluateBackupChecks(view({ restore: { last: bad, lastSuccess: ok } }), NOW);
    expect(ids(issues)).toEqual(['backup-check/shop/shop-db/restore:critical']);
  });

  it('warns about a skipped restore, a failed catalog and an old last success', () => {
    const skipped = result({ ok: false, stage: 'skipped', error: 'above maxSizeGi' });
    const cat = result({
      kind: 'catalog',
      ok: false,
      stage: 'catalog',
      error: 'no completed backup in the object store',
    });
    expect(ids(evaluateBackupChecks(view({ restore: { last: skipped }, catalog: { last: cat } }), NOW))).toEqual([
      'backup-check/shop/shop-db/catalog:warning',
      'backup-check/shop/shop-db/restore:warning',
    ]);
    const old = result({ finishedAt: '2026-11-20T10:00:00Z' });
    expect(ids(evaluateBackupChecks(view({ restore: { last: old, lastSuccess: old } }), NOW))).toEqual([
      'backup-check/shop/shop-db/restore-age:warning',
    ]);
  });

  it('shows "not set up" while the check is off', async () => {
    backupCheckState.view = null;
    const out = await new BackupCheckModule().run({ now: NOW } as never, () => true);
    expect(out.issues).toEqual([]);
    expect(out.summary).toMatchObject({ $t: 'backupCheck.summary.notConfigured' });
  });
});
