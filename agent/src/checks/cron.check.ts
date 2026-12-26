import { t } from '../i18n/text';
import type { CronJob, Inventory, Job } from '../inventory/inventory';
import { scheduleGapMs } from './backup-schedule';
import { ageText, condition, Issue, IssueAction } from './types';

const MIN = 60_000;
const HOUR = 60 * MIN;
/**
 * How long after its time a run may start. A schedule in local time also moves
 * by an hour when the clocks go back, unless it runs every hour anyway.
 */
const LATE_GRACE_MS = 15 * MIN;
const CLOCK_CHANGE_MS = HOUR;
/** A run that skips later ones is worth a word only once it has run this long, whatever its schedule. */
const BLOCKING_MIN_MS = HOUR;
/** Unfinished runs of one CronJob next to each other. */
const PILE = 3;

const unfinished = (job: Job): boolean =>
  !job.status?.completionTime &&
  condition(job.status?.conditions, 'Failed')?.status !== 'True' &&
  condition(job.status?.conditions, 'Complete')?.status !== 'True';

/**
 * CronJobs that quietly stopped doing their work. Nothing fails, so no failed
 * run is reported: a run that hangs holds back every later one
 * (`concurrencyPolicy: Forbid`) or lets them pile up (`Allow`, the default),
 * or the controller starts none at all. Only the length of the gap between two
 * runs is taken from the schedule, never a clock time: the controller may read
 * the schedule in a time zone the agent does not know. A run whose pod cannot
 * start is already in `podIssues`, with the reason.
 */
export function evaluateCronJobs(inv: Inventory, podIssues: Issue[] = []): Issue[] {
  if (inv.stale.includes('jobs') && inv.jobs.length === 0) {
    return []; // without the Jobs a long run looks like none at all
  }
  const reported = new Set(podIssues.map((i) => i.id));
  const issues: Issue[] = [];
  const now = inv.at.getTime();
  for (const cron of inv.cronjobs) {
    const gap =
      cron.spec?.suspend || reported.has(`pods/${cron.metadata.namespace ?? 'default'}/CronJob/${cron.metadata.name}`)
        ? null
        : scheduleGapMs(cron.spec?.schedule ?? '', inv.at);
    if (!gap) {
      continue;
    }
    const issue = judge(inv, cron, gap, now);
    if (issue) {
      issues.push(issue);
    }
  }
  return issues;
}

function judge(inv: Inventory, cron: CronJob, gap: number, now: number): Issue | null {
  const ns = cron.metadata.namespace ?? 'default';
  const key = `${ns}/${cron.metadata.name}`;
  const running = inv.jobs
    .filter(
      (j) =>
        (j.metadata.namespace ?? 'default') === ns &&
        j.metadata.ownerReferences?.some((o) => o.kind === 'CronJob' && o.name === cron.metadata.name) &&
        unfinished(j),
    )
    .sort((a, b) => (a.metadata.creationTimestamp ?? '').localeCompare(b.metadata.creationTimestamp ?? ''));
  const oldest = running[0];
  const since = Date.parse(oldest?.metadata.creationTimestamp ?? '');
  const issue = (title: Issue['title'], cause: Issue['cause'], actions: IssueAction[]): Issue => ({
    id: `jobs/${key}/late`,
    check: 'pods',
    severity: 'warning',
    title,
    cause,
    actions,
  });

  if (oldest && Number.isFinite(since)) {
    const age = now - since;
    if (age < Math.max(2 * gap, BLOCKING_MIN_MS)) {
      return null;
    }
    const pod = inv.pods.find(
      (p) =>
        (p.metadata.namespace ?? 'default') === ns &&
        p.metadata.ownerReferences?.some((o) => o.kind === 'Job' && o.name === oldest.metadata.name),
    );
    const logs: IssueAction[] = pod ? [{ type: 'logs', namespace: ns, pod: pod.metadata.name }] : [];
    if (cron.spec?.concurrencyPolicy === 'Forbid') {
      return issue(
        t('jobs.blocked.title', { cron: key, age: ageText(age) }),
        t('jobs.blocked.cause', { job: oldest.metadata.name }),
        logs,
      );
    }
    return running.length >= PILE
      ? issue(
          t('jobs.piling.title', { cron: key, n: running.length }),
          t('jobs.piling.cause', { job: oldest.metadata.name, age: ageText(age) }),
          logs,
        )
      : null;
  }

  // With a deadline a missed run is dropped for good, also right after the CronJob was suspended: nothing to tell apart.
  if (cron.spec?.startingDeadlineSeconds !== undefined) {
    return null;
  }
  const last = Date.parse(cron.status?.lastScheduleTime ?? cron.metadata.creationTimestamp ?? '');
  const allowed = gap + LATE_GRACE_MS + (gap > HOUR ? CLOCK_CHANGE_MS : 0);
  if (!Number.isFinite(last) || now - last < allowed) {
    return null;
  }
  return issue(
    t('jobs.late.title', { cron: key }),
    t(cron.status?.lastScheduleTime ? 'jobs.late.cause' : 'jobs.late.never', {
      age: ageText(now - last),
      schedule: cron.spec?.schedule ?? '',
    }),
    [],
  );
}
