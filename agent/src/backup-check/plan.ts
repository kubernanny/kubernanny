/**
 * Restore check (prototype, off by default, docs/backup-check/): what to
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
export interface RestoreTarget {
  /** Namespace and name of the source `Cluster`. Only read, never changed. */
  namespace: string;
  cluster: string;
  /**
   * Name of a barman-cloud `ObjectStore` in the SANDBOX namespace that points at
   * the source's backups (same destinationPath, read-only credentials). The
   * operator provides it and its Secret; the agent never reads Secrets.
   */
  objectStore: string;
  /** The source's serverName in the object store; default: the source cluster's name. */
  serverName?: string;
  /** Volume size of the restored instance; default: the source's `spec.storage.size`. */
  storageSize?: string;
  /**
   * Optional: a query that returns one timestamp, e.g. `select max(created_at) from orders`,
   * run in `database`, so the check can tell how fresh the restored data is.
   */
  freshness?: { database: string; sql: string };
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
    storage?: { size?: string; storageClass?: string };
    backup?: unknown;
    plugins?: { name: string; isWALArchiver?: boolean; parameters?: Record<string, string> }[];
  };
  status?: {
    phase?: string;
    readyInstances?: number;
    conditions?: { type: string; status: string; reason?: string; message?: string }[];
    lastSuccessfulBackup?: string;
  };
}

export const MANAGED_BY = 'kubernanny-backup-check';
export const LABEL_MANAGED = 'app.kubernetes.io/managed-by';
export const LABEL_RUN = 'kubernanny.io/backup-check-run';
export const LABEL_SOURCE = 'kubernanny.io/backup-check-source';
export const HEALTHY_PHASE = 'Cluster in healthy state';
/** Phases after which waiting longer does not help. */
const DEAD_PHASES = ['Cluster is unrecoverable and needs manual intervention'];
/** The last line the verify job prints, so a cut-off log is not read as complete. */
export const END_MARKER = 'KUBERNANNY-RESTORE-CHECK-END';
const BARMAN_PLUGIN = 'barman-cloud.cloudnative-pg.io';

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
  return null;
}

/**
 * The recovery Cluster for the sandbox. One instance, the source's image,
 * bootstrapped from the object store through the barman-cloud plugin, with
 * superuser access so the verify job can read every database. Deliberately
 * no `backup` and no `plugins`: it archives nothing, anywhere.
 */
export function recoveryCluster(
  id: string,
  target: RestoreTarget,
  source: CnpgClusterLike,
  sandbox: string,
): Record<string, unknown> {
  const size = target.storageSize ?? source.spec?.storage?.size ?? '1Gi';
  const storage: Record<string, unknown> = { size };
  if (source.spec?.storage?.storageClass) {
    storage.storageClass = source.spec.storage.storageClass;
  }
  const serverName =
    target.serverName ??
    source.spec?.plugins?.find((p) => p.name === BARMAN_PLUGIN)?.parameters?.serverName ??
    target.cluster;
  return {
    apiVersion: 'postgresql.cnpg.io/v1',
    kind: 'Cluster',
    metadata: { name: restoreName(id), namespace: sandbox, labels: labels(id, target) },
    spec: {
      instances: 1,
      ...(source.spec?.imageName ? { imageName: source.spec.imageName } : {}),
      enableSuperuserAccess: true,
      storage,
      bootstrap: { recovery: { source: 'origin' } },
      externalClusters: [
        {
          name: 'origin',
          plugin: { name: BARMAN_PLUGIN, parameters: { barmanObjectName: target.objectStore, serverName } },
        },
      ],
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
    'set -eu',
    `dbs=$(psql -At -d postgres -c "select datname from pg_database where datallowconn and not datistemplate and datname <> 'postgres' order by 1")`,
    'for db in $dbs; do',
    `  psql -At -d "$db" -c "${perDb}"`,
    'done',
  ];
  if (target.freshness) {
    const sql = `select json_build_object('freshness', (${target.freshness.sql.replace(/;\s*$/, '')})::timestamptz)`;
    lines.push(`psql -At -d ${shellQuote(target.freshness.database)} -c ${shellQuote(sql)}`);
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
  cluster: { uid: string; image?: string },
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
  target: string;
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationSeconds: number;
  ok: boolean;
  /** Where it stopped: restore, verify, cleanup, or done. */
  stage: 'refused' | 'restore' | 'verify' | 'done';
  error?: string;
  /** Seconds from creating the recovery cluster to Ready. */
  restoreSeconds?: number;
  databases?: DatabaseFigures[];
  /** Newest timestamp in the restored data (freshness query), and its age at the end of the check. */
  freshness?: string;
  freshnessAgeHours?: number;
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
