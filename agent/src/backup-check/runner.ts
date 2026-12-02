import type { KubeClient } from '../kube/kube-client';
import { KubeError } from '../kube/kube-client';
import {
  archives,
  CnpgClusterLike,
  judgeVerify,
  LABEL_MANAGED,
  LABEL_RUN,
  MANAGED_BY,
  parseVerifyLog,
  recoveryCluster,
  recoveryProgress,
  refuseTarget,
  RestoreCheckResult,
  restoreName,
  RestoreTarget,
  runId,
  verifyJob,
} from './plan';

/** The calls the check makes; a fake in the tests, `KubeClient` in the agent and the CLI. */
export type RestoreKube = Pick<KubeClient, 'get' | 'list' | 'create' | 'delete' | 'text'>;

export interface RunnerOptions {
  /** The namespace every object of the check is created in. Never the source's. */
  sandbox: string;
  /** The whole check, restore and verify, must end within this. */
  timeoutMs: number;
  /** How long cleanup waits for the objects to be gone before it reports leftovers. */
  cleanupTimeoutMs?: number;
  pollMs?: number;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

const CNPG = '/apis/postgresql.cnpg.io/v1';
const enc = encodeURIComponent;

interface JobLike {
  metadata: { name: string };
  status?: { succeeded?: number; failed?: number; conditions?: { type: string; status: string; message?: string }[] };
}

interface PodLike {
  metadata: { name: string; creationTimestamp?: string };
}

async function getOrNull<T>(kube: RestoreKube, path: string): Promise<T | null> {
  try {
    return await kube.get<T>(path);
  } catch (e) {
    if (e instanceof KubeError && e.status === 404) {
      return null;
    }
    throw e;
  }
}

async function deleteIfThere(kube: RestoreKube, path: string): Promise<void> {
  try {
    await kube.delete(path, { propagationPolicy: 'Background' });
  } catch (e) {
    if (!(e instanceof KubeError && e.status === 404)) {
      throw e;
    }
  }
}

function selector(pairs: Record<string, string>): string {
  return enc(
    Object.entries(pairs)
      .map(([k, v]) => `${k}=${v}`)
      .join(','),
  );
}

/**
 * What of the check is still in the sandbox: recovery clusters, verify jobs,
 * their pods and volumes, selected by label. With `run`, only that run's.
 * Secrets are not listed (the agent has no read on Secrets); CNPG's own
 * Secrets of the recovery cluster are owned by it and go with it.
 */
export async function remaining(kube: RestoreKube, sandbox: string, run?: string): Promise<string[]> {
  const sel = selector(run ? { [LABEL_MANAGED]: MANAGED_BY, [LABEL_RUN]: run } : { [LABEL_MANAGED]: MANAGED_BY });
  const ns = enc(sandbox);
  const [clusters, jobs, pods, pvcs] = await Promise.all([
    kube.list<{ metadata: { name: string } }>(`${CNPG}/namespaces/${ns}/clusters?labelSelector=${sel}`),
    kube.list<{ metadata: { name: string } }>(`/apis/batch/v1/namespaces/${ns}/jobs?labelSelector=${sel}`),
    kube.list<{ metadata: { name: string } }>(`/api/v1/namespaces/${ns}/pods?labelSelector=${sel}`),
    kube.list<{ metadata: { name: string } }>(`/api/v1/namespaces/${ns}/persistentvolumeclaims?labelSelector=${sel}`),
  ]);
  return [
    ...(clusters ?? []).map((o) => `Cluster/${o.metadata.name}`),
    ...(jobs ?? []).map((o) => `Job/${o.metadata.name}`),
    ...(pods ?? []).map((o) => `Pod/${o.metadata.name}`),
    ...(pvcs ?? []).map((o) => `PersistentVolumeClaim/${o.metadata.name}`),
  ];
}

/**
 * Deletes every object the check ever made in the sandbox (by label), e.g.
 * after the agent was killed in the middle of a check. Only clusters and jobs
 * are deleted; their pods and volumes follow through their owners.
 */
export async function sweep(kube: RestoreKube, sandbox: string, run?: string): Promise<void> {
  const sel = selector(run ? { [LABEL_MANAGED]: MANAGED_BY, [LABEL_RUN]: run } : { [LABEL_MANAGED]: MANAGED_BY });
  const ns = enc(sandbox);
  const [clusters, jobs] = await Promise.all([
    kube.list<{ metadata: { name: string } }>(`${CNPG}/namespaces/${ns}/clusters?labelSelector=${sel}`),
    kube.list<{ metadata: { name: string } }>(`/apis/batch/v1/namespaces/${ns}/jobs?labelSelector=${sel}`),
  ]);
  for (const j of jobs ?? []) {
    await deleteIfThere(kube, `/apis/batch/v1/namespaces/${ns}/jobs/${enc(j.metadata.name)}`);
  }
  for (const c of clusters ?? []) {
    await deleteIfThere(kube, `${CNPG}/namespaces/${ns}/clusters/${enc(c.metadata.name)}`);
  }
}

/**
 * One restore check of one CNPG cluster: restore into the sandbox, wait for
 * it, verify, and always clean up, whatever happened before. Never throws:
 * every failure ends up in the result.
 */
export async function runRestoreCheck(
  kube: RestoreKube,
  target: RestoreTarget,
  opts: RunnerOptions,
): Promise<RestoreCheckResult> {
  const now = opts.now ?? (() => new Date());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = opts.log ?? (() => undefined);
  const pollMs = opts.pollMs ?? 10_000;
  const started = now();
  const deadline = started.getTime() + opts.timeoutMs;
  const id = runId(started);
  const name = restoreName(id);
  const ns = enc(opts.sandbox);
  const result: RestoreCheckResult = {
    target: `${target.namespace}/${target.cluster}`,
    runId: id,
    startedAt: started.toISOString(),
    finishedAt: '',
    durationSeconds: 0,
    ok: false,
    stage: 'restore',
    leftovers: [],
  };
  let created = false;

  try {
    const source = await getOrNull<CnpgClusterLike>(
      kube,
      `${CNPG}/namespaces/${enc(target.namespace)}/clusters/${enc(target.cluster)}`,
    );
    result.sourceLastBackup = source?.status?.lastSuccessfulBackup;
    const refused = refuseTarget(target, opts.sandbox, source);
    if (refused) {
      result.stage = 'refused';
      result.error = refused;
      return result;
    }
    const manifest = recoveryCluster(id, target, source!, opts.sandbox);
    if (archives(manifest)) {
      // Cannot happen with recoveryCluster() as written; a guard against a later change.
      throw new Error('refusing to create a recovery cluster that could archive WAL');
    }
    log(`restoring ${result.target} into ${opts.sandbox}/${name}`);
    await kube.create(`${CNPG}/namespaces/${ns}/clusters`, manifest);
    created = true;

    let cluster: CnpgClusterLike | null = null;
    let lastPhase = '';
    for (;;) {
      cluster = await getOrNull<CnpgClusterLike>(kube, `${CNPG}/namespaces/${ns}/clusters/${name}`);
      const progress = recoveryProgress(cluster);
      if (progress.state === 'ready') {
        break;
      }
      if (progress.state === 'failed') {
        throw new Error(`restore failed: ${progress.reason}`);
      }
      if (progress.phase !== lastPhase) {
        log(`${name}: ${progress.phase}`);
        lastPhase = progress.phase;
      }
      if (now().getTime() + pollMs > deadline) {
        throw new Error(
          `restore not ready within ${Math.round(opts.timeoutMs / 60_000)} min (last phase: ${progress.phase})`,
        );
      }
      await sleep(pollMs);
    }
    result.restoreSeconds = Math.round((now().getTime() - started.getTime()) / 1000);
    log(`${name}: ready after ${result.restoreSeconds} s, verifying`);

    result.stage = 'verify';
    const uid = cluster!.metadata.uid;
    if (!uid) {
      throw new Error('the recovery cluster has no uid');
    }
    await kube.create(
      `/apis/batch/v1/namespaces/${ns}/jobs`,
      verifyJob(id, target, { uid, image: cluster!.spec?.imageName }, opts.sandbox),
    );
    for (;;) {
      const job = await getOrNull<JobLike>(kube, `/apis/batch/v1/namespaces/${ns}/jobs/${name}-verify`);
      if ((job?.status?.succeeded ?? 0) > 0) {
        break;
      }
      const failed = job?.status?.conditions?.find((c) => c.type === 'Failed' && c.status === 'True');
      if (failed) {
        throw new Error(`verify job failed: ${failed.message ?? 'see its pod log'}`);
      }
      if (now().getTime() + pollMs > deadline) {
        throw new Error('verify job did not finish in time');
      }
      await sleep(pollMs);
    }
    const pods =
      (await kube.list<PodLike>(
        `/api/v1/namespaces/${ns}/pods?labelSelector=${selector({ 'job-name': `${name}-verify` })}`,
      )) ?? [];
    const pod = pods
      .sort((a, b) => (a.metadata.creationTimestamp ?? '').localeCompare(b.metadata.creationTimestamp ?? ''))
      .pop();
    if (!pod) {
      throw new Error('the verify job has no pod to read');
    }
    const out = parseVerifyLog(
      await kube.text(`/api/v1/namespaces/${ns}/pods/${enc(pod.metadata.name)}/log?container=verify`, 256 * 1024),
    );
    result.databases = out.databases;
    if (out.freshness) {
      result.freshness = out.freshness;
      result.freshnessAgeHours = Math.round(((now().getTime() - Date.parse(out.freshness)) / 3_600_000) * 10) / 10;
    }
    const problem = judgeVerify(out);
    if (problem) {
      throw new Error(problem);
    }
    result.stage = 'done';
    result.ok = true;
  } catch (e) {
    result.ok = false;
    result.error = e instanceof Error ? e.message : String(e);
    log(`${result.target}: ${result.error}`);
  } finally {
    if (created) {
      result.leftovers = await cleanup(kube, opts.sandbox, id, {
        timeoutMs: opts.cleanupTimeoutMs ?? 5 * 60_000,
        pollMs,
        now,
        sleep,
      }).catch((e: unknown) => [`cleanup failed: ${e instanceof Error ? e.message : String(e)}`]);
      if (result.leftovers.length > 0) {
        result.ok = false;
        result.error ??= `left behind: ${result.leftovers.join(', ')}`;
      }
    }
    const finished = now();
    result.finishedAt = finished.toISOString();
    result.durationSeconds = Math.round((finished.getTime() - started.getTime()) / 1000);
  }
  return result;
}

/** Deletes one run's objects and waits until they are gone; what is still there at the end is returned. */
async function cleanup(
  kube: RestoreKube,
  sandbox: string,
  run: string,
  o: { timeoutMs: number; pollMs: number; now: () => Date; sleep: (ms: number) => Promise<void> },
): Promise<string[]> {
  await sweep(kube, sandbox, run);
  const until = o.now().getTime() + o.timeoutMs;
  for (;;) {
    const left = await remaining(kube, sandbox, run);
    if (left.length === 0 || o.now().getTime() + o.pollMs > until) {
      return left;
    }
    await o.sleep(o.pollMs);
  }
}
