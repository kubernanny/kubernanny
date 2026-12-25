import { evaluateCronJobs } from '../../checks/cron.check';
import { notReadyReason } from '../../checks/not-ready-reason';
import {
  configMapQuestions,
  evaluateFinishedPods,
  evaluatePods,
  evaluateRestarts,
  evaluateStuckTerminating,
  pendingOnly,
} from '../../checks/pods.check';
import { condition, Issue, IssueAction } from '../../checks/types';
import { allWorkloads, readiness } from '../../discovery/discovery';
import { startingWorkloads } from '../../discovery/starting';
import { rawOr, t, Text } from '../../i18n/text';
import { Inventory, selects, Workload } from '../../inventory/inventory';
import { CoreCheck } from '../module';
import { ModuleContext, ModuleResult } from '../types';

/** Deployments and StatefulSets without pods that would explain it (crashing pods are reported per pod). */
export function evaluateWorkloads(
  inv: Inventory,
  explained: Set<string>,
  /** Why its pods do not start, per workload: goes into the workload's own issue. */
  pending = new Map<string, Text>(),
): Issue[] {
  const issues: Issue[] = [];
  const starting = startingWorkloads(inv);
  for (const { kind, w } of allWorkloads(inv)) {
    const ns = w.metadata.namespace ?? 'default';
    const key = `${ns}/${kind}/${w.metadata.name}`;
    if (explained.has(key)) {
      continue;
    }
    const { ready, desired } = readiness(kind, w);
    const progressing = condition(w.status?.conditions, 'Progressing');
    const stuck = progressing?.reason === 'ProgressDeadlineExceeded';
    if (desired === 0 || (ready >= desired && !stuck)) {
      continue;
    }
    const created = Date.parse(w.metadata.creationTimestamp ?? '');
    // A rollout in its first minutes is not a problem yet.
    const young = Number.isFinite(created) && inv.at.getTime() - created < 5 * 60_000;
    if ((young || starting.has(key)) && !stuck) {
      continue;
    }
    const waiting = pending.get(key);
    const restart: IssueAction = { type: 'restart', kind, namespace: ns, name: w.metadata.name };
    issues.push({
      id: `workloads/${key}`,
      check: 'pods',
      severity: ready === 0 ? 'critical' : 'warning',
      title: t('workloads.title', { workload: `${ns}/${w.metadata.name}`, ready, desired }),
      cause:
        notReadyReason(inv, kind, w, desired) ??
        waiting ??
        (stuck
          ? rawOr(progressing?.message, t('workloads.stuck'))
          : ready === 0
            ? t(kind === 'DaemonSet' ? 'workloads.noneReady.daemonSet' : 'workloads.noneReady.replica')
            : t('workloads.someNotReady', { missing: desired - ready, desired })),
      actions: [restart],
    });
  }
  return issues;
}

/**
 * Pods a StatefulSet left behind that the StatefulSet of the same name no
 * longer takes over: deleted with `--cascade=orphan` (by hand, or by
 * `statefulset-recreate`) and created anew with a selector that no longer
 * matches their labels. The new StatefulSet cannot create its own pod of the
 * same name while the old one stands, so it stays short of replicas. A pod
 * whose StatefulSet matches it is adopted by the controller within moments and
 * not reported; one without a StatefulSet of that name was orphaned on purpose.
 */
export function evaluateOrphanedStatefulSetPods(inv: Inventory): Issue[] {
  const byStatefulSet = new Map<string, { sts: Workload; pods: string[] }>();
  for (const pod of inv.pods) {
    const name = pod.metadata.labels?.['statefulset.kubernetes.io/pod-name'];
    const ns = pod.metadata.namespace ?? 'default';
    if (
      !name ||
      pod.metadata.deletionTimestamp ||
      (pod.metadata.ownerReferences ?? []).some((o) => (o as { controller?: boolean }).controller === true)
    ) {
      continue;
    }
    const stsName = pod.metadata.name.replace(/-\d+$/, '');
    const sts = inv.statefulsets.find((s) => s.metadata.name === stsName && (s.metadata.namespace ?? 'default') === ns);
    if (!sts?.spec?.selector || selects(sts.spec.selector, pod.metadata.labels)) {
      continue;
    }
    const key = `${ns}/${stsName}`;
    const entry = byStatefulSet.get(key) ?? { sts, pods: [] };
    entry.pods.push(pod.metadata.name);
    byStatefulSet.set(key, entry);
  }
  return [...byStatefulSet].map(([key, { pods }]) => ({
    id: `workloads/${key.replace('/', '/StatefulSet/')}/orphaned`,
    check: 'pods',
    severity: 'warning' as const,
    title: t('workloads.orphaned.title', { statefulSet: key, n: pods.length }),
    cause: t('workloads.orphaned.cause', { pods: pods.sort().join(', '), n: pods.length }),
    actions: [],
  }));
}

/**
 * The cluster's DNS without a single pod (scaled to 0, deleted): then no name
 * resolves and most things fail in their own ways. Pods that are there but
 * not ready are their workload's issue. A distribution that serves DNS
 * without such a Service is not judged.
 */
export function evaluateClusterDns(inv: Inventory): Issue[] {
  const dns = inv.services.filter(
    (s) =>
      s.metadata.namespace === 'kube-system' &&
      s.spec?.ports?.some((p) => p.port === 53) &&
      Object.keys(s.spec.selector ?? {}).length > 0,
  );
  const served = dns.some((s) =>
    inv.pods.some(
      (p) =>
        p.metadata.namespace === 'kube-system' &&
        !p.metadata.deletionTimestamp &&
        selects({ matchLabels: s.spec?.selector }, p.metadata.labels),
    ),
  );
  return dns.length === 0 || served
    ? []
    : [
        {
          id: 'workloads/dns',
          check: 'pods',
          severity: 'critical',
          title: t('workloads.dns.title'),
          cause: t('workloads.dns.cause', { service: `kube-system/${dns[0].metadata.name}` }),
          actions: [],
        },
      ];
}

/** The label job-rerun puts on the copy of a failed stand-alone Job, naming the original. */
export const RERUN_LABEL = 'kubernanny.io/rerun-of';

/** The newest run of every CronJob, and stand-alone Jobs of the last day. */
export function evaluateJobs(inv: Inventory): Issue[] {
  const issues: Issue[] = [];
  const byCron = new Map<string, typeof inv.jobs>();
  const standalone: typeof inv.jobs = [];
  for (const job of inv.jobs) {
    const owner = job.metadata.ownerReferences?.find((o) => o.kind === 'CronJob');
    if (owner) {
      const key = `${job.metadata.namespace}/${owner.name}`;
      byCron.set(key, [...(byCron.get(key) ?? []), job]);
    } else {
      standalone.push(job);
    }
  }
  // A failed stand-alone Job that was run again (job-rerun labels the copy): the copy speaks for it now.
  const rerun = new Set(
    inv.jobs
      .map((j) => j.metadata.labels?.[RERUN_LABEL] && `${j.metadata.namespace}/${j.metadata.labels[RERUN_LABEL]}`)
      .filter(Boolean),
  );
  const failedOf = (job: (typeof inv.jobs)[number]) => condition(job.status?.conditions, 'Failed');
  const logsFor = (ns: string, jobName: string): IssueAction[] => {
    const pod = inv.pods
      .filter(
        (p) =>
          p.metadata.namespace === ns &&
          p.metadata.ownerReferences?.some((o) => o.kind === 'Job' && o.name === jobName),
      )
      .sort((a, b) => (b.metadata.creationTimestamp ?? '').localeCompare(a.metadata.creationTimestamp ?? ''))[0];
    return pod ? [{ type: 'logs', namespace: ns, pod: pod.metadata.name }] : [];
  };

  // The failed Job itself, so its pods, the warning and an alert on it (KubeJobFailed) go; only with its uid.
  const deleteFor = (job: (typeof inv.jobs)[number]): IssueAction[] =>
    job.metadata.uid
      ? [
          {
            type: 'job-delete',
            namespace: job.metadata.namespace ?? 'default',
            job: job.metadata.name,
            uid: job.metadata.uid,
          },
        ]
      : [];

  for (const [key, jobs] of byCron) {
    const latest = jobs
      .filter((j) => j.status?.completionTime || failedOf(j)?.status === 'True')
      .sort((a, b) => (b.metadata.creationTimestamp ?? '').localeCompare(a.metadata.creationTimestamp ?? ''))[0];
    const failed = latest && failedOf(latest);
    if (latest && failed?.status === 'True') {
      const ns = latest.metadata.namespace ?? 'default';
      issues.push({
        id: `jobs/${key}`,
        check: 'pods',
        severity: 'warning',
        title: t('jobs.cron.title', { cron: key }),
        cause: rawOr(failed.message ?? failed.reason, t('jobs.failed')),
        actions: [
          ...logsFor(ns, latest.metadata.name),
          {
            type: 'job-rerun',
            namespace: ns,
            from: 'CronJob',
            name: latest.metadata.ownerReferences!.find((o) => o.kind === 'CronJob')!.name,
          },
          ...deleteFor(latest),
        ],
      });
    }
  }
  for (const job of standalone) {
    const failed = failedOf(job);
    const at = Date.parse(failed?.lastTransitionTime ?? job.status?.startTime ?? '');
    if (
      failed?.status === 'True' &&
      Number.isFinite(at) &&
      inv.at.getTime() - at < 86_400_000 &&
      !rerun.has(`${job.metadata.namespace}/${job.metadata.name}`)
    ) {
      const ns = job.metadata.namespace ?? 'default';
      // Only a Job nobody owns: one an operator (or Argo CD hook, Helm hook controller) created is that controller's to run again.
      const own = (job.metadata.ownerReferences ?? []).length === 0;
      issues.push({
        id: `jobs/${ns}/${job.metadata.name}`,
        check: 'pods',
        severity: 'warning',
        title: t('jobs.job.title', { job: `${ns}/${job.metadata.name}` }),
        cause: rawOr(failed.message ?? failed.reason, t('jobs.failed')),
        actions: [
          ...logsFor(ns, job.metadata.name),
          ...(own
            ? [{ type: 'job-rerun' as const, namespace: ns, from: 'Job' as const, name: job.metadata.name }]
            : []),
          ...(own ? deleteFor(job) : []),
        ],
      });
    }
  }
  return issues;
}

export class WorkloadsCheck extends CoreCheck {
  readonly id = 'pods';
  override readonly uses = [
    'pods',
    'deployments',
    'statefulsets',
    'daemonsets',
    'jobs',
    'cronjobs',
    'services',
  ] as const;
  readonly name = t('module.pods.name');
  readonly icon = 'cube-outline';
  readonly description = t('module.pods.description');
  readonly reads = [];
  override readonly actions = [
    'restart',
    'logs',
    'job-rerun',
    'job-delete',
    'cleanup-pods',
    'force-delete-terminating',
    'config-change-hint',
  ] as const;

  protected async check(ctx: ModuleContext): Promise<ModuleResult> {
    const podIssues = evaluatePods(
      ctx.inv.pods,
      ctx.now,
      ctx.restartOn ? await changedConfigMaps(ctx) : undefined,
      ctx.inv.jobs,
    );
    const pending = pendingOnly(ctx.inv.pods, ctx.now);
    // A workload whose crashing pods are already reported needs no second issue. Pods that do not
    // start are different: the workload was reported before their grace period ended, and stays the
    // one issue (with its severity), now with the reason.
    const explained = new Set(podIssues.map((i) => i.id.replace(/^pods\//, '')).filter((key) => !pending.has(key)));
    const workloadIssues = evaluateWorkloads(ctx.inv, explained, pending);
    const reported = new Set(workloadIssues.map((i) => i.id.replace(/^workloads\//, '')));
    const issues = [
      ...podIssues.filter((i) => !reported.has(i.id.replace(/^pods\//, ''))),
      ...workloadIssues,
      ...evaluateOrphanedStatefulSetPods(ctx.inv),
      ...evaluateRestarts(ctx.inv.pods, ctx.now),
      ...evaluateClusterDns(ctx.inv),
      ...evaluateJobs(ctx.inv),
      ...evaluateCronJobs(ctx.inv, podIssues),
      ...evaluateStuckTerminating(ctx.inv.pods, ctx.inv.nodes, ctx.now),
      ...evaluateFinishedPods(ctx.inv.pods, ctx.inv.jobs, ctx.now),
    ];
    const running = ctx.inv.pods.filter((p) => p.status?.phase === 'Running').length;
    const restarts = ctx.inv.pods.reduce(
      (sum, p) => sum + (p.status?.containerStatuses ?? []).reduce((s, c) => s + c.restartCount, 0),
      0,
    );
    const all = allWorkloads(ctx.inv);
    return {
      issues,
      stats: [
        {
          label: t('pods.stat.running'),
          value: `${running}/${ctx.inv.pods.filter((p) => p.status?.phase !== 'Succeeded').length}`,
        },
        { label: t('stat.workloads'), value: String(all.length) },
        { label: t('pods.stat.cronJobs'), value: String(ctx.inv.cronjobs.length) },
        { label: t('pods.stat.restarts'), value: String(restarts) },
      ],
      summary:
        issues.length === 0
          ? t('pods.summary.ok', { n: all.length })
          : t('pods.summary.problems', { n: issues.length }),
    };
  }
}

/** At most this many ConfigMaps are read per run, so a namespace full of crash loops costs a bounded number of calls. */
const MAX_CONFIGMAP_READS = 20;

/**
 * For each crash-looping pod that reads ConfigMaps through env/envFrom: the
 * first of them changed after the container last started. Reads only their
 * metadata (`PartialObjectMetadata`), never `data`; the change time is the
 * newest managedFields entry. Only with the opt-in `config-change-hint`
 * (its `get` on ConfigMaps could read their data, which the agent never
 * asks for). Without it, or on any error, the pod gets no such hint.
 */
async function changedConfigMaps(ctx: ModuleContext): Promise<Map<string, string>> {
  const questions = configMapQuestions(ctx.inv.pods, ctx.now);
  const out = new Map<string, string>();
  const cache = new Map<string, Promise<number | null>>();
  const changedAt = (ns: string, name: string): Promise<number | null> => {
    const key = `${ns}/${name}`;
    if (!cache.has(key)) {
      cache.set(
        key,
        cache.size >= MAX_CONFIGMAP_READS
          ? Promise.resolve(null)
          : ctx.kube
              .metadata<{ metadata?: { managedFields?: { time?: string }[]; creationTimestamp?: string } }>(
                `/api/v1/namespaces/${encodeURIComponent(ns)}/configmaps/${encodeURIComponent(name)}`,
              )
              .then((m) => {
                const times = [...(m.metadata?.managedFields ?? []).map((f) => f.time), m.metadata?.creationTimestamp]
                  .map((x) => Date.parse(x ?? ''))
                  .filter(Number.isFinite);
                return times.length ? Math.max(...times) : null;
              })
              .catch(() => null),
      );
    }
    return cache.get(key)!;
  };
  for (const [pod, q] of questions) {
    const since = Date.parse(q.since);
    for (const name of q.configMaps) {
      const at = await changedAt(q.namespace, name);
      if (at !== null && at > since) {
        out.set(pod, name);
        break;
      }
    }
  }
  return out;
}
