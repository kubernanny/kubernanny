/**
 * The cheap check (prototype): read the backup catalog in the object store
 * with `barman-cloud-backup-list`, without restoring anything. It proves that
 * the backups CNPG reports are really in the store, readable with the
 * credentials a restore would use, and how old the newest one is. It does not
 * prove that they restore: that is the full check (plan.ts, runner.ts).
 */
import { BackupSource, BarmanObjectStore, labels, RestoreTarget } from './plan';

export const CATALOG_END = 'KUBERNANNY-CATALOG-END';

/** Environment variables barman-cloud reads, by the key of CNPG's `s3Credentials`. */
const S3_ENV: Record<string, string> = {
  accessKeyId: 'AWS_ACCESS_KEY_ID',
  secretAccessKey: 'AWS_SECRET_ACCESS_KEY',
  region: 'AWS_DEFAULT_REGION',
  sessionToken: 'AWS_SESSION_TOKEN',
};

/** Name of the catalog job: `kn-cat-<run>`. */
export function catalogName(id: string): string {
  return `kn-cat-${id}`;
}

/**
 * The catalog job. Credentials come from Secrets in the sandbox through the
 * kubelet, as for the restore; the agent never reads them. `image` must
 * contain barman-cloud: the source's own PostgreSQL image for an in-tree
 * store (CNPG's "system" images ship it), the plugin's sidecar image for an
 * ObjectStore.
 */
export function catalogJob(
  id: string,
  target: RestoreTarget,
  store: BarmanObjectStore,
  serverName: string,
  image: string,
  sandbox: string,
  pullSecrets: { name: string }[] = [],
): Record<string, unknown> {
  const env: Record<string, unknown>[] = [];
  for (const [key, ref] of Object.entries(store.s3Credentials ?? {})) {
    if (typeof ref === 'object' && ref && S3_ENV[key]) {
      env.push({ name: S3_ENV[key], valueFrom: { secretKeyRef: { name: ref.name, key: ref.key } } });
    }
  }
  const args = ['--format', 'json', '--cloud-provider', 'aws-s3'];
  if (store.endpointURL) {
    args.push('--endpoint-url', store.endpointURL);
  }
  const volumes: Record<string, unknown>[] = [{ name: 'tmp', emptyDir: {} }];
  const mounts: Record<string, unknown>[] = [{ name: 'tmp', mountPath: '/tmp' }];
  if (store.endpointCA) {
    volumes.push({
      name: 'endpoint-ca',
      secret: { secretName: store.endpointCA.name, items: [{ key: store.endpointCA.key, path: 'ca.crt' }] },
    });
    mounts.push({ name: 'endpoint-ca', mountPath: '/endpoint-ca', readOnly: true });
    env.push({ name: 'AWS_CA_BUNDLE', value: '/endpoint-ca/ca.crt' });
  }
  env.push({ name: 'HOME', value: '/tmp' });
  const quoted = [...args, store.destinationPath, serverName].map((a) => `'${a.replace(/'/g, `'"'"'`)}'`).join(' ');
  return {
    apiVersion: 'batch/v1',
    kind: 'Job',
    metadata: { name: catalogName(id), namespace: sandbox, labels: labels(id, target) },
    spec: {
      backoffLimit: 1,
      activeDeadlineSeconds: 300,
      ttlSecondsAfterFinished: 3600,
      template: {
        metadata: { labels: labels(id, target) },
        spec: {
          restartPolicy: 'Never',
          automountServiceAccountToken: false,
          ...(pullSecrets.length ? { imagePullSecrets: pullSecrets } : {}),
          securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } },
          volumes,
          containers: [
            {
              name: 'catalog',
              image,
              command: ['sh', '-c', `set -eu\nbarman-cloud-backup-list ${quoted}\necho ${CATALOG_END}`],
              env,
              volumeMounts: mounts,
              resources: { requests: { cpu: '10m', memory: '64Mi' }, limits: { memory: '256Mi' } },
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

/** The store a catalog job reads: the source's in-tree one, or the sandbox ObjectStore's configuration. */
export function catalogStore(
  from: BackupSource,
  objectStore: { spec?: { configuration?: BarmanObjectStore } } | null,
): BarmanObjectStore | string {
  if (from.kind === 'in-tree') {
    return from.store;
  }
  const config = objectStore?.spec?.configuration;
  if (!config?.destinationPath) {
    return `ObjectStore ${from.objectStore} not found in the sandbox, or it has no destinationPath`;
  }
  if (config.azureCredentials || config.googleCredentials || !config.s3Credentials) {
    return 'only S3 object stores are supported by the prototype';
  }
  return config;
}

export interface CatalogBackup {
  id: string;
  status: string;
  endedAt?: string;
}

/**
 * Reads barman-cloud-backup-list's JSON (`{"backups_list": [...]}`). Times
 * come as ctime strings without a zone ("Wed Dec  2 02:00:05 2026") from the
 * container, which runs in UTC, or as ISO strings; both are read as UTC.
 * Null when the output is not complete.
 */
export function parseCatalog(log: string): CatalogBackup[] | null {
  if (!log.includes(CATALOG_END)) {
    return null;
  }
  const start = log.indexOf('{');
  const end = log.lastIndexOf('}');
  if (start < 0 || end < start) {
    return null;
  }
  let parsed: { backups_list?: Record<string, unknown>[] };
  try {
    parsed = JSON.parse(log.slice(start, end + 1)) as typeof parsed;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed.backups_list)) {
    return null;
  }
  return parsed.backups_list
    .filter((b) => typeof b.backup_id === 'string')
    .map((b) => {
      const raw = typeof b.end_time === 'string' ? b.end_time : undefined;
      const ms = raw ? Date.parse(/(Z|[+-]\d\d:?\d\d|UTC|GMT)$/.test(raw) ? raw : `${raw} UTC`) : Number.NaN;
      return {
        id: b.backup_id as string,
        status: typeof b.status === 'string' ? b.status : 'UNKNOWN',
        ...(Number.isFinite(ms) ? { endedAt: new Date(ms).toISOString() } : {}),
      };
    });
}

export interface CatalogVerdict {
  ok: boolean;
  error?: string;
  newest?: { id: string; endedAt?: string; ageHours?: number };
  count: number;
}

/**
 * What the catalog says. Fails when no backup completed, when the newest is
 * older than `maxAgeHours`, and when CNPG reports a successful backup that is
 * more than an hour newer than anything in the store (CNPG's status and the
 * store disagree: a different bucket, a lifecycle rule, a broken upload).
 */
export function judgeCatalog(
  backups: CatalogBackup[],
  now: Date,
  maxAgeHours: number,
  cnpgLastSuccess?: string,
): CatalogVerdict {
  const done = backups
    .filter((b) => b.status === 'DONE' && b.endedAt)
    .sort((a, b) => a.endedAt!.localeCompare(b.endedAt!));
  const newest = done.at(-1);
  if (!newest) {
    return { ok: false, error: 'no completed backup in the object store', count: 0 };
  }
  const ageHours = Math.round(((now.getTime() - Date.parse(newest.endedAt!)) / 3_600_000) * 10) / 10;
  const verdict: CatalogVerdict = {
    ok: true,
    newest: { id: newest.id, endedAt: newest.endedAt, ageHours },
    count: done.length,
  };
  if (ageHours > maxAgeHours) {
    return {
      ...verdict,
      ok: false,
      error: `the newest backup in the object store is ${ageHours} h old (limit ${maxAgeHours} h)`,
    };
  }
  const reported = Date.parse(cnpgLastSuccess ?? '');
  if (Number.isFinite(reported) && reported - Date.parse(newest.endedAt!) > 3_600_000) {
    return {
      ...verdict,
      ok: false,
      error: `CNPG reports a backup at ${cnpgLastSuccess}, but the newest in the object store ended ${newest.endedAt}`,
    };
  }
  return verdict;
}
