import { ageText, Issue } from '../checks/types';
import { t, Text } from '../i18n/text';
import { CoreCheck } from '../modules/module';
import { DetailSection, ModuleContext, ModuleResult, Stat } from '../modules/types';
import type { RestoreCheckResult, RestoreTarget } from './plan';
import { BackupCheckStatus, intervalHours, targetKey } from './schedule';

/**
 * What the backup check found, for the module. Set by BackupCheckService
 * (null while the check is off), read by the module on every run: the checks
 * themselves run on their own schedule, far less often than the run loop.
 */
export interface BackupCheckView {
  targets: RestoreTarget[];
  status: BackupCheckStatus | null;
  /** Show a hint per target after a successful restore (Helm `backupCheck.successHint`). */
  successHint: boolean;
}

export const backupCheckState: { view: BackupCheckView | null } = { view: null };

/** Two missed rounds before the age of the last success becomes a problem. */
const MISSED_ROUNDS = 2;

function hoursAgo(now: Date, iso: string | undefined): number {
  return (now.getTime() - Date.parse(iso ?? '')) / 3_600_000;
}

/**
 * Issues from the stored results:
 * - restore failed (could not start, no tables, timed out): critical, because
 *   a backup that does not restore is data at risk now;
 * - catalog check failed, or something was left in the sandbox: warning;
 * - the last successful restore is older than two rounds: warning (the
 *   check is not running, or keeps being skipped);
 * - a restore skipped (above maxSizeGi) or refused (configuration): warning,
 *   so a check that never runs does not look like one that passes;
 * - with `successHint`, a hint per target after a successful restore.
 */
export function evaluateBackupChecks(view: BackupCheckView, now: Date): Issue[] {
  const issues: Issue[] = [];
  for (const target of view.targets) {
    const key = targetKey(target);
    const perTarget = view.status?.targets[key];
    const base = `backup-check/${key}`;
    const restore = perTarget?.restore;
    const catalog = perTarget?.catalog;

    if (catalog && !catalog.last.ok) {
      issues.push({
        id: `${base}/catalog`,
        check: 'backup-check',
        severity: 'warning',
        title: t('backupCheck.catalog.title', { cluster: key }),
        cause: t('backupCheck.cause', { error: catalog.last.error ?? '' }),
        actions: [],
      });
    }

    if (restore && !restore.last.ok) {
      const stage = restore.last.stage;
      const leftOnly = restore.last.leftovers.length > 0 && stage === 'done';
      issues.push({
        id: `${base}/restore`,
        check: 'backup-check',
        severity: stage === 'restore' || stage === 'verify' ? 'critical' : 'warning',
        title:
          stage === 'skipped'
            ? t('backupCheck.restore.skipped', { cluster: key })
            : stage === 'refused'
              ? t('backupCheck.restore.refused', { cluster: key })
              : leftOnly
                ? t('backupCheck.restore.leftovers', { cluster: key })
                : t('backupCheck.restore.failed', { cluster: key }),
        cause: t('backupCheck.cause', { error: restore.last.error ?? '' }),
        actions: [],
      });
      continue;
    }

    const interval = intervalHours(target, 'restore');
    if (interval !== null && restore?.lastSuccess) {
      const age = hoursAgo(now, restore.lastSuccess.finishedAt);
      if (age > MISSED_ROUNDS * interval) {
        issues.push({
          id: `${base}/restore-age`,
          check: 'backup-check',
          severity: 'warning',
          title: t('backupCheck.restore.old', { cluster: key, age: ageText(age * 3_600_000) }),
          cause: t('backupCheck.restore.oldCause', { hours: interval }),
          actions: [],
        });
      } else if (view.successHint) {
        issues.push({
          id: `${base}/restore-ok`,
          check: 'backup-check',
          severity: 'info',
          title: t('backupCheck.restore.ok', {
            cluster: key,
            age: ageText(age * 3_600_000),
            minutes: Math.max(1, Math.round(restore.lastSuccess.durationSeconds / 60)),
          }),
          cause: t('backupCheck.restore.okCause', { tables: tablesOf(restore.lastSuccess) }),
          actions: [],
        });
      }
    }
  }
  return issues;
}

function tablesOf(r: RestoreCheckResult): number {
  return (r.databases ?? []).reduce((s, d) => s + d.tables, 0);
}

function when(now: Date, r: RestoreCheckResult | undefined): string | Text {
  return r ? t('common.ago', { age: ageText(now.getTime() - Date.parse(r.finishedAt)) }) : t('backupCheck.never');
}

export function backupCheckDetails(view: BackupCheckView, now: Date): DetailSection[] {
  return [
    {
      title: t('backupCheck.details.title'),
      kind: 'list',
      rows: view.targets.map((target) => {
        const per = view.status?.targets[targetKey(target)];
        const restore = per?.restore;
        const catalog = per?.catalog;
        const failed = (restore && !restore.last.ok) || (catalog && !catalog.last.ok);
        return {
          name: targetKey(target),
          sub: restore?.lastSuccess
            ? t('backupCheck.details.restored', {
                when: when(now, restore.lastSuccess),
                minutes: Math.max(1, Math.round(restore.lastSuccess.durationSeconds / 60)),
                tables: tablesOf(restore.lastSuccess),
              })
            : t('backupCheck.details.notRestored'),
          tone: failed ? 'critical' : restore?.lastSuccess ? 'ok' : 'muted',
          meta: [
            {
              text: catalog?.last.newestBackup
                ? t('backupCheck.details.newest', {
                    age: ageText((catalog.last.newestBackup.ageHours ?? 0) * 3_600_000),
                    count: catalog.last.backupCount ?? 0,
                  })
                : t('backupCheck.details.noCatalog'),
              tone: catalog && !catalog.last.ok ? 'warning' : undefined,
            },
            ...(restore?.last.freshnessAgeHours !== undefined
              ? [
                  {
                    text: t('backupCheck.details.freshness', {
                      age: ageText(restore.last.freshnessAgeHours * 3_600_000),
                    }),
                  },
                ]
              : []),
          ],
        };
      }),
    },
  ];
}

/**
 * The backup check on the app's module list: off unless the deployment
 * switched it on (`backupCheck.enabled`), like vulnerabilities. Reads nothing
 * itself; the checks run in BackupCheckService with their own Role.
 */
export class BackupCheckModule extends CoreCheck {
  readonly id = 'backup-check';
  readonly name = t('module.backupCheck.name');
  readonly icon = 'shield-checkmark-outline';
  readonly description = t('module.backupCheck.description');
  readonly reads = [];
  override readonly uses = [];
  override readonly defaultOff = true;

  protected check(ctx: ModuleContext): Promise<ModuleResult> {
    const view = backupCheckState.view;
    if (!view || view.targets.length === 0) {
      return Promise.resolve({
        issues: [],
        stats: [{ label: t('backupCheck.stat.state'), value: t('backupCheck.notConfigured'), tone: 'muted' }],
        summary: t('backupCheck.summary.notConfigured'),
      });
    }
    const issues = evaluateBackupChecks(view, ctx.now);
    const restored = view.targets.filter((tg) => view.status?.targets[targetKey(tg)]?.restore?.lastSuccess).length;
    const stats: Stat[] = [
      { label: t('backupCheck.stat.targets'), value: String(view.targets.length) },
      {
        label: t('backupCheck.stat.restored'),
        value: `${restored}/${view.targets.length}`,
        tone: restored === view.targets.length ? 'ok' : 'warning',
      },
    ];
    const problems = issues.filter((i) => i.severity !== 'info');
    return Promise.resolve({
      issues,
      stats,
      details: backupCheckDetails(view, ctx.now),
      summary: problems.length > 0 ? problems[0].title : t('backupCheck.summary.ok', { n: restored }),
    });
  }
}
