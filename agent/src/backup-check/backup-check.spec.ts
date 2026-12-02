import { describe, expect, it } from 'vitest';

import { KubeError } from '../kube/kube-client';
import { loadBackupCheckConfig, mergeStatus, parseTargets } from './backup-check.service';
import {
  archives,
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
  verifyJob,
  verifyScript,
} from './plan';
import { RestoreKube, runRestoreCheck } from './runner';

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
  /** Gets of the recovery cluster before it reports healthy; Infinity = never. */
  readyAfter = 2;
  /** What the verify pod prints. */
  verifyLog = `${JSON.stringify({ db: 'shop', tables: 2, rows: 6200, bytes: 9_000_000 })}\n${END_MARKER}\n`;
  /** Deleting a Cluster leaves its PVC behind (a stuck finalizer). */
  stuckPvc = false;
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
        o.status = { succeeded: 1 };
        const pod = `${o.metadata.name}-abcde`;
        this.objects.set(`/api/v1/namespaces/${SANDBOX}/pods/${pod}`, {
          metadata: {
            name: pod,
            labels: { ...o.metadata.labels, 'job-name': o.metadata.name },
            creationTimestamp: '2026-12-02T10:00:00Z',
          },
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

  text(path: string): Promise<string> {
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
    expect(script).toContain(`psql -At -d 'o'"'"'shop' -c`);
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
      intervalHours: 168,
      timeoutMinutes: 60,
      targets: [TARGET],
    });
  });

  it('refuses malformed targets and a target in the sandbox', () => {
    expect(() => parseTargets('[{"namespace":"shop"}]')).toThrow(/must be a JSON list/);
    expect(() => parseTargets('nope')).toThrow(/not valid JSON/);
    expect(() =>
      loadBackupCheckConfig({
        BACKUP_CHECK: 'on',
        BACKUP_CHECK_TARGETS: JSON.stringify([{ ...TARGET, namespace: SANDBOX }]),
      }),
    ).toThrow(/sandbox/);
  });

  it('keeps the last success when a later check fails', () => {
    const ok = { target: 'shop/shop-db', ok: true, runId: 'a' } as RestoreCheckResult;
    const bad = { target: 'shop/shop-db', ok: false, runId: 'b' } as RestoreCheckResult;
    const status = mergeStatus(mergeStatus(null, ok), bad);
    expect(status.targets['shop/shop-db']).toEqual({ last: bad, lastSuccess: ok });
  });
});
