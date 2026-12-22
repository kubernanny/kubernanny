import {
  CnpgCluster,
  CnpgObjectStore,
  evaluateCnpg,
  hibernated,
  withBackupLimits,
  withObjectStores,
} from '../../checks/cnpg.check';
import { ageText } from '../../checks/types';
import { t } from '../../i18n/text';
import { cnpgDetails, CnpgScheduledBackup } from '../details';
import { Integration } from '../module';
import { ModuleContext, ModuleResult, Stat } from '../types';
import { optionalList } from './util';

export class CnpgIntegration extends Integration {
  readonly id = 'cnpg';
  override readonly actions = ['cnpg-backup', 'logs'] as const;
  readonly reads = [
    {
      group: 'postgresql.cnpg.io',
      resource: 'clusters',
      why: 'instances, failover state and last backup per database cluster',
    },
    {
      group: 'postgresql.cnpg.io',
      resource: 'scheduledbackups',
      why: 'schedule of every scheduled backup (how old the last one may be), last and next run',
    },
    {
      group: 'barmancloud.cnpg.io',
      resource: 'objectstores',
      why: 'last backup and destination of clusters that use the barman-cloud plugin',
    },
  ];
  protected async inspect(ctx: ModuleContext): Promise<ModuleResult> {
    const [found, scheduled, stores] = await Promise.all([
      ctx.kube.list<CnpgCluster>('/apis/postgresql.cnpg.io/v1/clusters').then((l) => l ?? []),
      optionalList<CnpgScheduledBackup>(ctx, '/apis/postgresql.cnpg.io/v1/scheduledbackups'),
      // Not there without the plugin, and not readable with a chart older than the agent: both as before the plugin.
      optionalList<CnpgObjectStore>(ctx, '/apis/barmancloud.cnpg.io/v1/objectstores'),
    ]);
    const clusters = withBackupLimits(
      withObjectStores(found, stores),
      scheduled ?? [],
      ctx.config.backupMaxAgeHours,
      ctx.now,
    );
    const running = clusters.filter((c) => !hibernated(c));
    ctx.data.cnpgClusters = clusters;
    const issues = evaluateCnpg(clusters, ctx.now, { backupMaxAgeHours: ctx.config.backupMaxAgeHours });
    const instances = running.reduce((s, c) => s + (c.spec?.instances ?? 0), 0);
    const ready = running.reduce((s, c) => s + (c.status?.readyInstances ?? 0), 0);
    const backups = running
      .map((c) => ({ at: Date.parse(c.status?.lastSuccessfulBackup ?? ''), limit: c.backupMaxAgeHours! }))
      .filter((b) => Number.isFinite(b.at));
    const oldest = backups.length ? Math.min(...backups.map((b) => b.at)) : null;
    const stats: Stat[] = [
      { label: t('cnpg.stat.clusters'), value: String(clusters.length) },
      {
        label: t('cnpg.stat.instancesReady'),
        value: `${ready}/${instances}`,
        tone: ready === instances ? 'ok' : 'warning',
      },
    ];
    if (oldest !== null) {
      stats.push({
        label: t('cnpg.stat.oldestBackup'),
        value: t('common.ago', { age: ageText(ctx.now.getTime() - oldest) }),
        tone: backups.some((b) => ctx.now.getTime() - b.at > b.limit * 3_600_000) ? 'warning' : 'ok',
      });
    }
    const details = cnpgDetails(clusters, ctx.now, ctx.config.backupMaxAgeHours, scheduled ?? []);
    return {
      issues,
      stats,
      details,
      summary: issues.length === 0 ? t('cnpg.summary.ok', { n: clusters.length }) : issues[0].title,
    };
  }
}
