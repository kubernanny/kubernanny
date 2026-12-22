import { rawOr, t } from '../i18n/text';
import { backupLimitHours } from './backup-schedule';
import { ageText, Condition, condition, Issue, IssueAction, ObjectMeta } from './types';

export interface CnpgCluster {
  metadata: ObjectMeta;
  spec?: {
    instances?: number;
    backup?: { barmanObjectStore?: { destinationPath?: string } } | null;
    plugins?: { name: string; enabled?: boolean; parameters?: Record<string, string> }[];
  };
  status?: {
    phase?: string;
    instances?: number;
    readyInstances?: number;
    currentPrimary?: string;
    lastSuccessfulBackup?: string;
    lastFailedBackup?: string;
    conditions?: Condition[];
  };
  /** Where the barman-cloud plugin puts the backups; added by `withObjectStores`, not a field of CNPG. */
  backupDestination?: string;
  /** How old its last backup may be, from its ScheduledBackups; added by `withBackupLimits`, not a field of CNPG. */
  backupMaxAgeHours?: number;
}

/** Shut down on purpose (`cnpg.io/hibernation: on`): no instance runs, and no backup either. */
export function hibernated(cluster: CnpgCluster): boolean {
  return cluster.metadata.annotations?.['cnpg.io/hibernation'] === 'on';
}

/** The barman-cloud plugin's object store: location, and per server (cluster) when it last backed up. */
export interface CnpgObjectStore {
  metadata: ObjectMeta;
  spec?: { configuration?: { destinationPath?: string } };
  status?: {
    serverRecoveryWindow?: Record<string, { lastSuccessfulBackupTime?: string; lastFailedBackupTime?: string }>;
  };
}

export interface CnpgOptions {
  /** A daily ScheduledBackup plus slack. */
  backupMaxAgeHours: number;
}

const HEALTHY_PHASE = 'Cluster in healthy state';

/** The plugin that backs up to an ObjectStore. CNPG has it next to `spec.backup` until 1.31, from 1.32 only the plugin. */
export const BARMAN_PLUGIN = 'barman-cloud.cloudnative-pg.io';

function barmanPlugin(cluster: CnpgCluster) {
  return cluster.spec?.plugins?.find((p) => p.name === BARMAN_PLUGIN && p.enabled !== false);
}

export function hasBackup(cluster: CnpgCluster): boolean {
  return (
    Boolean(cluster.spec?.backup) ||
    Boolean(cluster.spec?.plugins?.some((p) => p.name.includes('barman') && p.enabled !== false))
  );
}

/** What a `Backup` of this cluster has to say about the method: nothing for CNPG's own (the default), or the plugin. */
export function backupMethod(
  cluster: CnpgCluster,
): { method: 'plugin'; pluginConfiguration: { name: string } } | Record<string, never> {
  return barmanPlugin(cluster) && !cluster.spec?.backup?.barmanObjectStore
    ? { method: 'plugin', pluginConfiguration: { name: BARMAN_PLUGIN } }
    : {};
}

function newest(a: string | undefined, b: string | undefined): string | undefined {
  const [x, y] = [Date.parse(a ?? ''), Date.parse(b ?? '')];
  return Number.isFinite(y) && !(x >= y) ? b : a;
}

/**
 * A backup of the barman-cloud plugin is recorded in its ObjectStore, and the
 * Cluster's own `lastSuccessfulBackup` stays where it was before the plugin.
 * Returns the clusters with the newer of the two, so everything that reads the
 * last backup works for both ways. Clusters without the plugin are unchanged,
 * and so is everything when the stores could not be read (null).
 */
export function withObjectStores(clusters: CnpgCluster[], stores: CnpgObjectStore[] | null): CnpgCluster[] {
  const key = (ns: string | undefined, name: string) => `${ns ?? 'default'}/${name}`;
  const byName = new Map((stores ?? []).map((s) => [key(s.metadata.namespace, s.metadata.name), s]));
  return clusters.map((c) => {
    const parameters = barmanPlugin(c)?.parameters;
    const store = byName.get(key(c.metadata.namespace, parameters?.barmanObjectName ?? ''));
    if (!store) {
      return c;
    }
    const window = store.status?.serverRecoveryWindow?.[parameters?.serverName || c.metadata.name];
    return {
      ...c,
      backupDestination: store.spec?.configuration?.destinationPath,
      status: {
        ...c.status,
        lastSuccessfulBackup: newest(c.status?.lastSuccessfulBackup, window?.lastSuccessfulBackupTime),
        lastFailedBackup: newest(c.status?.lastFailedBackup, window?.lastFailedBackupTime),
      },
    };
  });
}

/** Gives every cluster the age its last backup may have: from its ScheduledBackups, no limit while it hibernates. */
export function withBackupLimits(
  clusters: CnpgCluster[],
  scheduled: {
    metadata: ObjectMeta;
    spec?: { schedule?: string; suspend?: boolean; cluster?: { name?: string } };
  }[],
  configured: number,
  now: Date,
): CnpgCluster[] {
  return clusters.map((c) => ({
    ...c,
    backupMaxAgeHours: hibernated(c)
      ? Infinity
      : backupLimitHours(
          scheduled
            .filter(
              (s) =>
                !s.spec?.suspend &&
                s.spec?.cluster?.name === c.metadata.name &&
                (s.metadata.namespace ?? 'default') === (c.metadata.namespace ?? 'default'),
            )
            .map((s) => s.spec?.schedule),
          configured,
          now,
        ),
  }));
}

export function evaluateCnpg(clusters: CnpgCluster[], now: Date, opts: CnpgOptions): Issue[] {
  const issues: Issue[] = [];
  for (const c of clusters) {
    if (hibernated(c)) {
      continue;
    }
    const ns = c.metadata.namespace ?? 'default';
    const name = c.metadata.name;
    const base = `cnpg/${ns}/${name}`;
    const backupAction: IssueAction = { type: 'cnpg-backup', namespace: ns, cluster: name };
    const primaryLogs: IssueAction[] = c.status?.currentPrimary
      ? [{ type: 'logs', namespace: ns, pod: c.status.currentPrimary, container: 'postgres' }]
      : [];

    const wanted = c.spec?.instances ?? c.status?.instances ?? 1;
    const ready = c.status?.readyInstances ?? 0;
    if (ready === 0) {
      issues.push({
        id: `${base}/instances`,
        check: 'cnpg',
        severity: 'critical',
        title: t('cnpg.noInstance.title', { cluster: `${ns}/${name}` }),
        cause: rawOr(c.status?.phase, t('cnpg.noInstance.cause')),
        actions: primaryLogs,
      });
    } else if (ready < wanted || (c.status?.phase && c.status.phase !== HEALTHY_PHASE)) {
      issues.push({
        id: `${base}/instances`,
        check: 'cnpg',
        severity: 'warning',
        title: t('cnpg.instances.title', { cluster: `${ns}/${name}`, ready, wanted }),
        cause: rawOr(c.status?.phase, t('cnpg.instances.cause')),
        actions: primaryLogs,
      });
    }

    if (!hasBackup(c)) {
      continue;
    }

    // WAL archiving failing is the quiet killer: the primary keeps every
    // segment it cannot upload until its volume is full.
    const archiving = condition(c.status?.conditions, 'ContinuousArchiving');
    if (archiving?.status === 'False') {
      issues.push({
        id: `${base}/archiving`,
        check: 'cnpg',
        severity: 'critical',
        title: t('cnpg.archiving.title', { cluster: `${ns}/${name}` }),
        cause: t('cnpg.archiving.cause', { message: archiving.message ?? archiving.reason }),
        actions: primaryLogs,
      });
    }

    const lastOk = Date.parse(c.status?.lastSuccessfulBackup ?? '');
    const lastFailed = Date.parse(c.status?.lastFailedBackup ?? '');
    const maxAgeHours = c.backupMaxAgeHours ?? opts.backupMaxAgeHours;
    const maxAge = maxAgeHours * 3_600_000;
    if (!Number.isFinite(lastOk)) {
      issues.push({
        id: `${base}/backup`,
        check: 'cnpg',
        severity: 'warning',
        title: t('cnpg.noBackup.title', { cluster: `${ns}/${name}` }),
        cause: t('cnpg.noBackup.cause'),
        actions: [backupAction],
      });
    } else if (now.getTime() - lastOk > maxAge) {
      const age = now.getTime() - lastOk;
      const failedSince = Number.isFinite(lastFailed) && lastFailed > lastOk;
      issues.push({
        id: `${base}/backup`,
        check: 'cnpg',
        severity: age > 2 * maxAge ? 'critical' : 'warning',
        title: t('cnpg.oldBackup.title', { cluster: `${ns}/${name}`, age: ageText(age) }),
        cause: failedSince
          ? t('cnpg.oldBackup.failing', { at: c.status?.lastFailedBackup?.slice(0, 16).replace('T', ' ') ?? '' })
          : t('cnpg.oldBackup.expected', { hours: maxAgeHours }),
        actions: [backupAction],
      });
    } else if (
      Number.isFinite(lastFailed) &&
      lastFailed > lastOk &&
      // The condition is CNPG's own; a failed run of the plugin is only in its ObjectStore.
      (barmanPlugin(c) || condition(c.status?.conditions, 'LastBackupSucceeded')?.status === 'False')
    ) {
      // The newest run failed while the last good one is still young: the
      // same warning Longhorn and etcd get, before the age limit is reached.
      const failed = condition(c.status?.conditions, 'LastBackupSucceeded');
      issues.push({
        id: `${base}/backup`,
        check: 'cnpg',
        severity: 'warning',
        title: t('cnpg.backupFailed.title', { cluster: `${ns}/${name}` }),
        cause: rawOr(
          failed?.status === 'False' ? failed.message : undefined,
          t('cnpg.oldBackup.failing', { at: c.status?.lastFailedBackup?.slice(0, 16).replace('T', ' ') ?? '' }),
        ),
        actions: [backupAction],
      });
    }
  }
  return issues;
}
