import { BARMAN_PLUGIN, type CnpgObjectStore, withObjectStores } from '../checks/cnpg.check';
import type { KubeClient } from '../kube/kube-client';
import { KubeError } from '../kube/kube-client';
import { catalogJob, catalogName, catalogStore, judgeCatalog, parseCatalog } from './catalog';
import {
  archives,
  BackupSource,
  backupSource,
  BarmanObjectStore,
  CnpgClusterLike,
  imageOf,
  judgeVerify,
  LABEL_MANAGED,
  LABEL_RUN,
  MANAGED_BY,
  parseVerifyLog,
  pullSecretsOf,
  recoveryCluster,
  recoveryProgress,
  refuseTarget,
  RestoreCheckResult,
  restoreName,
  RestoreTarget,
  runId,
  sizeGi,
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
  /** Restore up to the end of this base backup only (`recoverTo: backup-end`); from the last catalog check. */
  backupId?: string;
}

const CNPG = '/apis/postgresql.cnpg.io/v1';
const enc = encodeURIComponent;

interface JobLike {
  metadata: { name: string };
  status?: { succeeded?: number; failed?: number; conditions?: { type: string; status: string; message?: string }[] };
}

interface ContainerStatusLike {
  name: string;
  state?: ContainerStateLike;
  lastState?: ContainerStateLike;
}

interface ContainerStateLike {
  waiting?: { reason?: string; message?: string };
  terminated?: { exitCode?: number; reason?: string; message?: string };
}

interface PodLike {
  metadata: { name: string; creationTimestamp?: string };
  status?: { initContainerStatuses?: ContainerStatusLike[]; containerStatuses?: ContainerStatusLike[] };
}

/** About 1.8 KB per backup in barman's list: room for thousands of them. */
const MAX_CATALOG_LOG = 8 * 1024 * 1024;
/** Waiting for these is normal, not the reason of a failure. */
const STARTING = ['ContainerCreating', 'PodInitializing'];
const MAX_REASON = 300;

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

/** The source's last backup: in its status, or with the barman-cloud plugin in its ObjectStore, whichever is newer. */
async function lastBackupOf(
  kube: RestoreKube,
  target: { namespace: string },
  source: CnpgClusterLike | null,
): Promise<string | undefined> {
  const store = source?.spec?.plugins?.find((p) => p.name === BARMAN_PLUGIN)?.parameters?.barmanObjectName;
  if (!source || !store) {
    return source?.status?.lastSuccessfulBackup;
  }
  // Only for comparison: without it (or without the permission) the check goes on with what the Cluster says.
  const found = await getOrNull<CnpgObjectStore>(
    kube,
    `/apis/barmancloud.cnpg.io/v1/namespaces/${enc(target.namespace)}/objectstores/${enc(store)}`,
  ).catch(() => null);
  return withObjectStores([source], found && [found])[0]!.status?.lastSuccessfulBackup;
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

/** The newest of the pods, by creation. */
function newestPod(pods: PodLike[] | null): PodLike | undefined {
  return [...(pods ?? [])]
    .sort((a, b) => (a.metadata.creationTimestamp ?? '').localeCompare(b.metadata.creationTimestamp ?? ''))
    .pop();
}

const MAX_ERROR = 4096;

/**
 * Without what a URL may hold in secret: everything up to its last `@` (a password may hold `/` and `@`) and its
 * whole query (signatures), also of a path alone. By word and in one pass, since the text comes from another pod's log; cut first, and
 * without the word the cut went through.
 */
export function withoutCredentials(text: string): string {
  const short = text.length > MAX_ERROR ? `${text.slice(0, text.lastIndexOf(' ', MAX_ERROR) + 1)}…` : text;
  return short
    .split(/(\s+)/)
    .map((word) => {
      const scheme = word.indexOf('://');
      const at = word.lastIndexOf('@');
      const user = scheme >= 0 && at > scheme;
      const rest = user ? word.slice(at) : word;
      // An `@` may also stand in the query: what follows it may then be further parameters.
      const query = rest.search(user ? /[?&]/ : /\?/);
      const kept = query >= 0 && rest.includes('=', query) ? `${rest.slice(0, query)}?…` : rest;
      return user ? `${word.slice(0, scheme)}://…${kept}` : kept;
    })
    .join('');
}

/** The line of a log that says what went wrong: the last error, else the last line. JSON logs (CNPG) give their message. */
export function reasonInLog(log: string): string | undefined {
  const lines = log
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        const v = JSON.parse(line) as Record<string, unknown>;
        const parts = [v.msg, v.error].filter((x): x is string => typeof x === 'string' && x !== '');
        return { text: parts.join(': ') || line, error: v.level === 'error' };
      } catch {
        return { text: line, error: /\b(error|fatal|exception)\b/i.test(line) };
      }
    });
  const text = (lines.filter((l) => l.error).pop() ?? lines.pop())?.text;
  return text && withoutCredentials(text);
}

/**
 * Why the pods of this selector fail, from the kubelet (no image, no Secret, a
 * command that does not exist) or from the failed container's log. Best
 * effort: it explains a failure, so a problem here must not hide it.
 */
async function podProblem(
  kube: RestoreKube,
  sandbox: string,
  pairs: Record<string, string>,
): Promise<string | undefined> {
  try {
    const ns = enc(sandbox);
    const pod = newestPod(await kube.list<PodLike>(`/api/v1/namespaces/${ns}/pods?labelSelector=${selector(pairs)}`));
    const containers = [...(pod?.status?.initContainerStatuses ?? []), ...(pod?.status?.containerStatuses ?? [])];
    for (const c of containers) {
      const ended = [c.state?.terminated, c.lastState?.terminated].find((t) => t && t.exitCode !== 0);
      const waiting = c.state?.waiting;
      let text: string | undefined;
      if (ended) {
        const previous = c.state?.terminated ? '' : '&previous=true';
        const log =
          ended.message ??
          (await kube
            .text(
              `/api/v1/namespaces/${ns}/pods/${enc(pod!.metadata.name)}/log?container=${enc(c.name)}&tailLines=40${previous}`,
              256 * 1024,
            )
            .catch(() => ''));
        text = reasonInLog(log) ?? ended.reason;
      } else if (waiting?.reason && !STARTING.includes(waiting.reason)) {
        text = withoutCredentials([waiting.reason, waiting.message].filter(Boolean).join(': '));
      }
      if (text) {
        return `${c.name}: ${text}`.slice(0, MAX_REASON);
      }
    }
  } catch {
    // The failure is reported without its reason.
  }
  return undefined;
}

function because(reason: string | undefined): string {
  return reason ? ` (${reason})` : '';
}

interface Waiting {
  deadline: number;
  pollMs: number;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
}

/** Waits for a job to succeed and returns its newest pod's log; throws when it fails or runs out of time. */
async function jobLog(
  kube: RestoreKube,
  sandbox: string,
  job: string,
  container: string,
  w: Waiting,
  maxBytes = 256 * 1024,
): Promise<string> {
  const ns = enc(sandbox);
  for (;;) {
    const j = await getOrNull<JobLike>(kube, `/apis/batch/v1/namespaces/${ns}/jobs/${enc(job)}`);
    if ((j?.status?.succeeded ?? 0) > 0) {
      break;
    }
    const failed = j?.status?.conditions?.find((c) => c.type === 'Failed' && c.status === 'True');
    if (failed) {
      const reason = await podProblem(kube, sandbox, { 'job-name': job });
      throw new Error(`job ${job} failed: ${reason ?? failed.message ?? 'see its pod log'}`);
    }
    if (w.now().getTime() + w.pollMs > w.deadline) {
      const reason = await podProblem(kube, sandbox, { 'job-name': job });
      throw new Error(`job ${job} did not finish in time${because(reason)}`);
    }
    await w.sleep(w.pollMs);
  }
  const pod = newestPod(
    await kube.list<PodLike>(`/api/v1/namespaces/${ns}/pods?labelSelector=${selector({ 'job-name': job })}`),
  );
  if (!pod) {
    throw new Error(`job ${job} has no pod to read`);
  }
  return kube.text(`/api/v1/namespaces/${ns}/pods/${enc(pod.metadata.name)}/log?container=${enc(container)}`, maxBytes);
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
    kind: 'restore',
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
    result.sourceLastBackup = await lastBackupOf(kube, target, source);
    const refused = refuseTarget(target, opts.sandbox, source);
    if (refused) {
      result.stage = 'refused';
      result.error = refused;
      return result;
    }
    const settings = target.restore || {};
    const size = sizeGi(target.storageSize ?? source!.spec?.storage?.size);
    if (settings.maxSizeGi !== undefined && !(size <= settings.maxSizeGi)) {
      result.stage = 'skipped';
      result.error = `the source's volume (${Number.isFinite(size) ? `${Math.round(size)} GiB` : 'unknown size'}) is above maxSizeGi ${settings.maxSizeGi}`;
      return result;
    }
    const backupId = settings.recoverTo === 'backup-end' ? opts.backupId : undefined;
    if (settings.recoverTo === 'backup-end' && !backupId) {
      log(`${result.target}: no backup id from a catalog check yet, restoring to the latest WAL instead`);
    }
    const manifest = recoveryCluster(id, target, source!, opts.sandbox, backupId);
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
        throw new Error(
          `restore failed: ${progress.reason}${because(await podProblem(kube, opts.sandbox, { [LABEL_RUN]: id }))}`,
        );
      }
      if (progress.phase !== lastPhase) {
        log(`${name}: ${progress.phase}`);
        lastPhase = progress.phase;
      }
      if (now().getTime() + pollMs > deadline) {
        throw new Error(
          `restore not ready within ${Math.round(opts.timeoutMs / 60_000)} min (last phase: ${progress.phase})${because(
            await podProblem(kube, opts.sandbox, { [LABEL_RUN]: id }),
          )}`,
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
      verifyJob(
        id,
        target,
        { uid, image: cluster!.spec?.imageName, pullSecrets: cluster!.spec?.imagePullSecrets },
        opts.sandbox,
      ),
    );
    const out = parseVerifyLog(
      await jobLog(kube, opts.sandbox, `${name}-verify`, 'verify', { deadline, pollMs, now, sleep }),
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
    result.error = withoutCredentials(e instanceof Error ? e.message : String(e));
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

export interface CatalogOptions extends RunnerOptions {
  /** Image with barman-cloud for an ObjectStore (plugin) source: the plugin's sidecar image. */
  barmanImage: string;
  /** Newest backup older than this fails the check. */
  maxAgeHours: number;
}

/**
 * The cheap check of one cluster: a job lists the backups in the object
 * store, the agent judges the list, and the job is deleted again. No restore,
 * no volume, a few seconds and a few MiB.
 */
export async function runCatalogCheck(
  kube: RestoreKube,
  target: RestoreTarget,
  opts: CatalogOptions,
): Promise<RestoreCheckResult> {
  const now = opts.now ?? (() => new Date());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pollMs = opts.pollMs ?? 5_000;
  const started = now();
  const id = runId(started);
  const result: RestoreCheckResult = {
    kind: 'catalog',
    target: `${target.namespace}/${target.cluster}`,
    runId: id,
    startedAt: started.toISOString(),
    finishedAt: '',
    durationSeconds: 0,
    ok: false,
    stage: 'catalog',
    leftovers: [],
  };
  let created = false;
  try {
    const source = await getOrNull<CnpgClusterLike>(
      kube,
      `${CNPG}/namespaces/${enc(target.namespace)}/clusters/${enc(target.cluster)}`,
    );
    result.sourceLastBackup = await lastBackupOf(kube, target, source);
    const refused = refuseTarget(target, opts.sandbox, source);
    if (refused) {
      result.stage = 'refused';
      result.error = refused;
      return result;
    }
    const from = backupSource(target, source!) as BackupSource;
    const objectStore =
      from.kind === 'plugin'
        ? await getOrNull<{ spec?: { configuration?: BarmanObjectStore } }>(
            kube,
            `/apis/barmancloud.cnpg.io/v1/namespaces/${enc(opts.sandbox)}/objectstores/${enc(from.objectStore)}`,
          )
        : null;
    const store = catalogStore(from, objectStore);
    if (typeof store === 'string') {
      result.stage = 'refused';
      result.error = store;
      return result;
    }
    const image = from.kind === 'in-tree' ? (imageOf(target, source!) ?? opts.barmanImage) : opts.barmanImage;
    const pullSecrets = from.kind === 'in-tree' ? pullSecretsOf(target, source!) : [];
    await kube.create(
      `/apis/batch/v1/namespaces/${enc(opts.sandbox)}/jobs`,
      catalogJob(id, target, store, from.serverName, image, opts.sandbox, pullSecrets),
    );
    created = true;
    const backups = parseCatalog(
      await jobLog(
        kube,
        opts.sandbox,
        catalogName(id),
        'catalog',
        { deadline: started.getTime() + opts.timeoutMs, pollMs, now, sleep },
        MAX_CATALOG_LOG,
      ),
    );
    if (!backups) {
      throw new Error('could not read the backup list (output cut off or not JSON)');
    }
    const verdict = judgeCatalog(backups, now(), opts.maxAgeHours, result.sourceLastBackup);
    result.newestBackup = verdict.newest;
    result.backupCount = verdict.count;
    if (!verdict.ok) {
      throw new Error(verdict.error);
    }
    result.stage = 'done';
    result.ok = true;
  } catch (e) {
    result.ok = false;
    result.error = withoutCredentials(e instanceof Error ? e.message : String(e));
    opts.log?.(`${result.target}: ${result.error}`);
  } finally {
    if (created) {
      result.leftovers = await cleanup(kube, opts.sandbox, id, {
        timeoutMs: opts.cleanupTimeoutMs ?? 60_000,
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
