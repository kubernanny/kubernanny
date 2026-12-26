/**
 * Restore check (prototype, off by default, docs/BACKUP-CHECK.md): what to
 * create in the sandbox namespace for one CloudNativePG cluster, and how to
 * read the result. Pure functions only; runner.ts does the I/O.
 *
 * Safety rules that live here, so they are tested without a cluster:
 * - Everything is created in the sandbox namespace, never in the source's.
 * - The recovery cluster has no `backup` section and no plugin with
 *   `isWALArchiver`, so it can never write WAL into the source's archive.
 * - Every object carries MANAGED_BY and the run id, so a crashed run's
 *   leftovers are found and deleted by label.
 */

/** One database cluster to test, from BACKUP_CHECK_TARGETS (Helm `backupCheck.targets`). */
import { BARMAN_PLUGIN } from '../checks/cnpg.check';

export interface RestoreTarget {
  /** Namespace and name of the source `Cluster`. Only read, never changed. */
  namespace: string;
  cluster: string;
  /**
   * Source backs up through the barman-cloud plugin: name of an `ObjectStore`
   * in the SANDBOX namespace that points at the source's backups (same
   * destinationPath, read-only credentials). Provided by the operator, like
   * its Secret; the agent never reads Secrets.
   */
  objectStore?: string;
  /**
   * Source backs up with the in-tree `spec.backup.barmanObjectStore`: the
   * destination and endpoint are taken from the source, the credentials from
   * this Secret in the SANDBOX namespace, with the same keys the source's
   * Secret uses (read-only credentials recommended). Default: a Secret of the
   * same name as the source's.
   */
  credentialsSecret?: string;
  /** The source's serverName in the object store; default: the source cluster's name. */
  serverName?: string;
  /** Volume size of the restored instance; default: the source's `spec.storage.size`. */
  storageSize?: string;
  /**
   * Optional: a query that returns one timestamp, e.g. `select max(created_at) from orders`,
   * run in `database`, so the check can tell how fresh the restored data is.
   */
  freshness?: { database: string; sql: string };
  /**
   * The cheap check: read the backup catalog in the object store (a job with
   * barman-cloud, no restore). Default every 24 h; `false` switches it off.
   */
  catalog?: { intervalHours?: number } | false;
  /** The real restore. Default every 168 h (weekly); `false` switches it off. */
  restore?: RestoreSettings | false;
  /** Local time window (agent's TZ) in which checks may start, e.g. "10:00-14:00". Default: any time. */
  window?: string;
  /**
   * PostgreSQL image for the restore and the catalog check (in-tree sources)
   * and its pull secrets, which must exist in the sandbox. Default: the
   * source's `imageName` and `imagePullSecrets`.
   */
  image?: string;
  imagePullSecrets?: string[];
}

export interface RestoreSettings {
  intervalHours?: number;
  /** Restore and verify must end within this; default BACKUP_CHECK_TIMEOUT_MINUTES (60). */
  timeoutMinutes?: number;
  /** Storage class of the restored volume; default the source's. A cheap local class keeps the cost down. */
  storageClass?: string;
  /** Resources of the restored instance; default requests 100m CPU and 512Mi, limit 2Gi memory. */
  resources?: { requests?: Record<string, string>; limits?: Record<string, string> };
  /** Skip the restore (and say so) when the source's volume is larger than this, in GiB. */
  maxSizeGi?: number;
  /**
   * `latest` (default): replay every archived WAL segment, so the check covers
   * the WAL archive too. `backup-end`: stop as soon as the newest base backup
   * is consistent (needs the catalog check's backup id): faster, but leaves
   * the WAL archive untested.
   */
  recoverTo?: 'latest' | 'backup-end';
}

/** The fields of a CNPG Cluster the check reads. */
export interface CnpgClusterLike {
  metadata: {
    name: string;
    namespace?: string;
    uid?: string;
    creationTimestamp?: string;
    labels?: Record<string, string>;
  };
  spec?: {
    imageName?: string;
    imagePullSecrets?: { name: string }[];
    storage?: { size?: string; storageClass?: string };
    postgresql?: { parameters?: Record<string, string> };
    backup?: { barmanObjectStore?: BarmanObjectStore } | null;
    plugins?: { name: string; isWALArchiver?: boolean; parameters?: Record<string, string> }[];
  };
  status?: {
    phase?: string;
    readyInstances?: number;
    conditions?: { type: string; status: string; reason?: string; message?: string }[];
    lastSuccessfulBackup?: string;
  };
}

/** The in-tree object store of a CNPG Cluster, as far as a restore needs it. */
export interface BarmanObjectStore {
  destinationPath: string;
  endpointURL?: string;
  serverName?: string;
  endpointCA?: { name: string; key: string };
  s3Credentials?: Record<string, { name: string; key: string } | boolean | undefined>;
  azureCredentials?: unknown;
  googleCredentials?: unknown;
}

/**
 * Settings PostgreSQL requires to be at least the source's while it replays
 * WAL ("insufficient parameter settings" otherwise): a source with
 * max_connections 200 cannot be restored into CNPG's default of 100.
 */
export const RECOVERY_FLOOR_PARAMETERS = [
  'max_connections',
  'max_worker_processes',
  'max_wal_senders',
  'max_prepared_transactions',
  'max_locks_per_transaction',
] as const;

export const MANAGED_BY = 'kubernanny-backup-check';
export const LABEL_MANAGED = 'app.kubernetes.io/managed-by';
export const LABEL_RUN = 'kubernanny.io/backup-check-run';
export const LABEL_SOURCE = 'kubernanny.io/backup-check-source';
export const HEALTHY_PHASE = 'Cluster in healthy state';
/** Phases after which waiting longer does not help. */
const DEAD_PHASES = ['Cluster is unrecoverable and needs manual intervention'];
/** The last line the verify job prints, so a cut-off log is not read as complete. */
export const END_MARKER = 'KUBERNANNY-RESTORE-CHECK-END';

/** A short run id: base36 time + random, fits into object names (max 63 with the prefix). */
export function runId(now: Date, random: () => number = Math.random): string {
  return `${now.getTime().toString(36)}${Math.floor(random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0')}`;
}

/** Name of the recovery cluster: `kn-rc-<run>`; short, so CNPG's derived names (`-1-full-recovery`, `-superuser`) fit. */
export function restoreName(id: string): string {
  return `kn-rc-${id}`;
}

export function labels(id: string, target: RestoreTarget): Record<string, string> {
  return {
    [LABEL_MANAGED]: MANAGED_BY,
    [LABEL_RUN]: id,
    [LABEL_SOURCE]: `${target.namespace}.${target.cluster}`.slice(0, 63),
  };
}

/** Why a target must not be tested, or null when it may. */
export function refuseTarget(target: RestoreTarget, sandbox: string, source: CnpgClusterLike | null): string | null {
  if (target.namespace === sandbox) {
    return `the source ${target.namespace}/${target.cluster} is in the sandbox namespace ${sandbox}; the sandbox must be a namespace of its own`;
  }
  if (!source) {
    return `the source cluster ${target.namespace}/${target.cluster} does not exist`;
  }
  if (source.metadata.labels?.[LABEL_MANAGED] === MANAGED_BY) {
    return `${target.namespace}/${target.cluster} is a restore check cluster itself`;
  }
  const store = backupSource(target, source);
  if (typeof store === 'string') {
    return store;
  }
  return null;
}

/** Where the backups are and how the sandbox reaches them, or why it cannot. */
export type BackupSource =
  | { kind: 'plugin'; objectStore: string; serverName: string }
  | { kind: 'in-tree'; store: BarmanObjectStore; serverName: string };

export function backupSource(target: RestoreTarget, source: CnpgClusterLike): BackupSource | string {
  const plugin = source.spec?.plugins?.find((p) => p.name === BARMAN_PLUGIN);
  const inTree = source.spec?.backup?.barmanObjectStore;
  if (target.objectStore) {
    return {
      kind: 'plugin',
      objectStore: target.objectStore,
      serverName: target.serverName ?? plugin?.parameters?.serverName ?? target.cluster,
    };
  }
  if (inTree?.destinationPath) {
    if (inTree.azureCredentials || inTree.googleCredentials || !inTree.s3Credentials) {
      return 'only S3 object stores are supported by the prototype';
    }
    const secret = target.credentialsSecret;
    const s3: Record<string, { name: string; key: string } | boolean | undefined> = {};
    for (const [k, v] of Object.entries(inTree.s3Credentials)) {
      s3[k] = typeof v === 'object' && v ? { name: secret ?? v.name, key: v.key } : v;
    }
    return {
      kind: 'in-tree',
      store: {
        destinationPath: inTree.destinationPath,
        ...(inTree.endpointURL ? { endpointURL: inTree.endpointURL } : {}),
        ...(inTree.endpointCA ? { endpointCA: inTree.endpointCA } : {}),
        s3Credentials: s3,
      },
      serverName: target.serverName ?? inTree.serverName ?? target.cluster,
    };
  }
  if (plugin) {
    return `${target.namespace}/${target.cluster} backs up through the barman-cloud plugin: name an ObjectStore in the sandbox (objectStore)`;
  }
  return `${target.namespace}/${target.cluster} has no object store backup to restore from`;
}

/** The image a restore or catalog job runs: the target's override, else the source's. */
export function imageOf(target: RestoreTarget, source: CnpgClusterLike): string | undefined {
  return target.image ?? source.spec?.imageName;
}

/** Pull secrets for that image, by name; they must exist in the sandbox. */
export function pullSecretsOf(target: RestoreTarget, source: CnpgClusterLike): { name: string }[] {
  return target.imagePullSecrets
    ? target.imagePullSecrets.map((name) => ({ name }))
    : (source.spec?.imagePullSecrets ?? []);
}

/** The source's values of RECOVERY_FLOOR_PARAMETERS, so the restore does not stop on them. */
export function recoveryParameters(source: CnpgClusterLike): Record<string, string> {
  const params = source.spec?.postgresql?.parameters ?? {};
  const out: Record<string, string> = {};
  for (const name of RECOVERY_FLOOR_PARAMETERS) {
    if (params[name] !== undefined) {
      out[name] = params[name];
    }
  }
  return out;
}

/** Size in GiB of a Kubernetes quantity like "50Gi", "500Mi", "1Ti" or "20G"; NaN if unreadable. */
export function sizeGi(quantity: string | undefined): number {
  const m = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|K|M|G|T)?$/.exec(quantity?.trim() ?? '');
  if (!m) {
    return Number.NaN;
  }
  const factor: Record<string, number> = {
    Ki: 1 / 1024 ** 2,
    Mi: 1 / 1024,
    Gi: 1,
    Ti: 1024,
    K: 1e3 / 1024 ** 3,
    M: 1e6 / 1024 ** 3,
    G: 1e9 / 1024 ** 3,
    T: 1e12 / 1024 ** 3,
  };
  return Number(m[1]) * (m[2] ? factor[m[2]] : 1 / 1024 ** 3);
}

/**
 * The recovery Cluster for the sandbox. One instance, the source's image and
 * pull secrets, the parameters PostgreSQL needs at least as high as the
 * source's for WAL replay, bootstrapped from the source's object store
 * (plugin or in-tree), with superuser access so the verify job can read every
 * database. Deliberately no `backup` and no `plugins`: it archives nothing.
 */
export function recoveryCluster(
  id: string,
  target: RestoreTarget,
  source: CnpgClusterLike,
  sandbox: string,
  backupId?: string,
): Record<string, unknown> {
  const from = backupSource(target, source);
  if (typeof from === 'string') {
    throw new Error(from);
  }
  const settings = target.restore || {};
  const size = target.storageSize ?? source.spec?.storage?.size ?? '1Gi';
  const storage: Record<string, unknown> = { size };
  const storageClass = settings.storageClass ?? source.spec?.storage?.storageClass;
  if (storageClass) {
    storage.storageClass = storageClass;
  }
  const origin =
    from.kind === 'plugin'
      ? {
          name: 'origin',
          plugin: {
            name: BARMAN_PLUGIN,
            parameters: { barmanObjectName: from.objectStore, serverName: from.serverName },
          },
        }
      : { name: 'origin', barmanObjectStore: { ...from.store, serverName: from.serverName } };
  const parameters = recoveryParameters(source);
  return {
    apiVersion: 'postgresql.cnpg.io/v1',
    kind: 'Cluster',
    metadata: { name: restoreName(id), namespace: sandbox, labels: labels(id, target) },
    spec: {
      instances: 1,
      ...(imageOf(target, source) ? { imageName: imageOf(target, source) } : {}),
      ...(pullSecretsOf(target, source).length ? { imagePullSecrets: pullSecretsOf(target, source) } : {}),
      ...(Object.keys(parameters).length ? { postgresql: { parameters } } : {}),
      enableSuperuserAccess: true,
      storage,
      // Requests small so it fits next to production; the limit keeps a runaway restore from starving a node.
      resources: settings.resources ?? { requests: { cpu: '100m', memory: '512Mi' }, limits: { memory: '2Gi' } },
      bootstrap: {
        recovery: {
          source: 'origin',
          // Only with a backup id: CNPG needs one for targetImmediate.
          ...(backupId ? { recoveryTarget: { backupID: backupId, targetImmediate: true } } : {}),
        },
      },
      externalClusters: [origin],
      inheritedMetadata: { labels: labels(id, target) },
    },
  };
}

/** The recovery cluster must never be able to archive: checked again on the object we send. */
export function archives(cluster: Record<string, unknown>): boolean {
  const spec = (cluster.spec ?? {}) as CnpgClusterLike['spec'];
  return Boolean(spec?.backup) || Boolean(spec?.plugins?.some((p) => p.isWALArchiver !== false));
}

export type Progress = { state: 'waiting'; phase: string } | { state: 'ready' } | { state: 'failed'; reason: string };

/** Where the recovery stands, from the Cluster's status. */
export function recoveryProgress(cluster: CnpgClusterLike | null): Progress {
  const phase = cluster?.status?.phase ?? '';
  const ready = cluster?.status?.conditions?.find((c) => c.type === 'Ready');
  if (phase === HEALTHY_PHASE && ready?.status === 'True' && (cluster?.status?.readyInstances ?? 0) >= 1) {
    return { state: 'ready' };
  }
  if (DEAD_PHASES.includes(phase)) {
    return { state: 'failed', reason: phase };
  }
  return { state: 'waiting', phase: phase || 'created' };
}

/** A shell word in single quotes: a single quote inside becomes '"'"'. */
function shellQuote(text: string): string {
  return `'${text.replace(/'/g, `'"'"'`)}'`;
}

/**
 * The script of the verify job: per database (except templates and
 * `postgres`) one JSON line with tables, estimated rows and size; then the
 * freshness query if one is configured; then END_MARKER. Row counts are
 * `pg_class.reltuples`, the planner's estimate from the last ANALYZE, which
 * is restored with the data: cheap on any size and good enough to tell
 * "empty" from "plausible".
 */
export function verifyScript(target: RestoreTarget): string {
  const perDb =
    "select json_build_object('db', current_database(), 'tables', count(*), " +
    "'rows', coalesce(sum(greatest(c.reltuples, 0))::bigint, 0), 'bytes', pg_database_size(current_database())) " +
    'from pg_class c join pg_namespace n on n.oid = c.relnamespace ' +
    "where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%'";
  const lines = [
    // An error as its code only: its text can quote a value of the database, and it ends up in a notification.
    'set -eu',
    `dbs=$(psql -v VERBOSITY=sqlstate -At -d postgres -c "select datname from pg_database where datallowconn and not datistemplate and datname <> 'postgres' order by 1")`,
    'for db in $dbs; do',
    `  psql -v VERBOSITY=sqlstate -At -d "$db" -c "${perDb}"`,
    'done',
  ];
  if (target.freshness) {
    const sql = `select json_build_object('freshness', (${target.freshness.sql.replace(/;\s*$/, '')})::timestamptz)`;
    lines.push(`psql -v VERBOSITY=sqlstate -At -d ${shellQuote(target.freshness.database)} -c ${shellQuote(sql)}`);
  }
  lines.push(`echo ${END_MARKER}`);
  return lines.join('\n');
}

/**
 * The verify Job: the restored cluster's own image (it has psql), connecting
 * to its `-rw` service as the superuser from the Secret CNPG made for it.
 * The kubelet reads that Secret for the pod; the agent never does. Owned by
 * the recovery Cluster, so deleting the Cluster deletes the Job too.
 */
export function verifyJob(
  id: string,
  target: RestoreTarget,
  cluster: { uid: string; image?: string; pullSecrets?: { name: string }[] },
  sandbox: string,
): Record<string, unknown> {
  const name = restoreName(id);
  const secret = { name: `${name}-superuser` };
  return {
    apiVersion: 'batch/v1',
    kind: 'Job',
    metadata: {
      name: `${name}-verify`,
      namespace: sandbox,
      labels: labels(id, target),
      ownerReferences: [
        { apiVersion: 'postgresql.cnpg.io/v1', kind: 'Cluster', name, uid: cluster.uid, blockOwnerDeletion: false },
      ],
    },
    spec: {
      backoffLimit: 2,
      activeDeadlineSeconds: 900,
      ttlSecondsAfterFinished: 3600,
      template: {
        metadata: { labels: labels(id, target) },
        spec: {
          restartPolicy: 'Never',
          automountServiceAccountToken: false,
          ...(cluster.pullSecrets?.length ? { imagePullSecrets: cluster.pullSecrets } : {}),
          securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } },
          containers: [
            {
              name: 'verify',
              image: cluster.image ?? 'ghcr.io/cloudnative-pg/postgresql:18',
              command: ['sh', '-c', verifyScript(target)],
              env: [
                { name: 'PGHOST', value: `${name}-rw` },
                { name: 'PGSSLMODE', value: 'require' },
                { name: 'PGCONNECT_TIMEOUT', value: '10' },
                { name: 'PGUSER', valueFrom: { secretKeyRef: { ...secret, key: 'username' } } },
                { name: 'PGPASSWORD', valueFrom: { secretKeyRef: { ...secret, key: 'password' } } },
              ],
              resources: { requests: { cpu: '10m', memory: '32Mi' }, limits: { memory: '128Mi' } },
              securityContext: {
                allowPrivilegeEscalation: false,
                readOnlyRootFilesystem: true,
                capabilities: { drop: ['ALL'] },
              },
            },
          ],
        },
      },
    },
  };
}

export interface DatabaseFigures {
  db: string;
  tables: number;
  rows: number;
  bytes: number;
}

export interface VerifyOutput {
  databases: DatabaseFigures[];
  /** The newest timestamp the freshness query returned, ISO. */
  freshness?: string;
  /** False when the end marker is missing: the log was cut off or the script stopped early. */
  complete: boolean;
}

/** Reads the verify job's log. Lines that are not ours (psql notices) are skipped. */
export function parseVerifyLog(log: string): VerifyOutput {
  const out: VerifyOutput = { databases: [], complete: false };
  for (const line of log.split('\n').map((l) => l.trim())) {
    if (line === END_MARKER) {
      out.complete = true;
      continue;
    }
    if (!line.startsWith('{')) {
      continue;
    }
    try {
      const v = JSON.parse(line) as Record<string, unknown>;
      if (typeof v.db === 'string') {
        out.databases.push({
          db: v.db,
          tables: Number(v.tables) || 0,
          rows: Number(v.rows) || 0,
          bytes: Number(v.bytes) || 0,
        });
      } else if (typeof v.freshness === 'string') {
        out.freshness = new Date(v.freshness).toISOString();
      }
    } catch {
      // not a line of ours
    }
  }
  return out;
}

/** What one check found. Kept in the status ConfigMap and shown by the CLI. */
export interface RestoreCheckResult {
  /** `catalog`: the backup list in the object store was read; `restore`: a real restore. */
  kind: 'catalog' | 'restore';
  target: string;
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationSeconds: number;
  ok: boolean;
  /** Where it stopped: restore, verify, cleanup, or done. */
  stage: 'refused' | 'skipped' | 'catalog' | 'restore' | 'verify' | 'done';
  error?: string;
  /** Seconds from creating the recovery cluster to Ready. */
  restoreSeconds?: number;
  databases?: DatabaseFigures[];
  /** Newest timestamp in the restored data (freshness query), and its age at the end of the check. */
  freshness?: string;
  freshnessAgeHours?: number;
  /** Catalog check: the newest completed backup in the object store, and how many there are. */
  newestBackup?: { id: string; endedAt?: string; ageHours?: number };
  backupCount?: number;
  /** The source's last successful backup according to CNPG, for comparison. */
  sourceLastBackup?: string;
  /** Objects of this run still present after cleanup ("kind/name"); empty means nothing was left behind. */
  leftovers: string[];
}

/** Judges what the verify job read: a restore that starts but holds no data is no restore. */
export function judgeVerify(out: VerifyOutput): string | null {
  if (!out.complete) {
    return 'the verify job did not finish its script (log cut off or a query failed)';
  }
  if (out.databases.length === 0) {
    return 'the restored cluster has no application database';
  }
  if (out.databases.every((d) => d.tables === 0)) {
    return 'the restored databases contain no tables';
  }
  return null;
}
