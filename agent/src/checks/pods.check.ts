import { t, Text } from '../i18n/text';
import { ageText, Condition, condition, Issue, IssueAction, ObjectMeta, WorkloadKind } from './types';

interface ContainerStatus {
  name: string;
  ready: boolean;
  restartCount: number;
  state?: {
    waiting?: { reason?: string; message?: string };
    terminated?: { reason?: string; exitCode?: number; startedAt?: string; finishedAt?: string };
    running?: { startedAt?: string };
  };
  lastState?: { terminated?: { reason?: string; exitCode?: number; startedAt?: string; finishedAt?: string } };
}

/** A container as the restart offer reads it: its memory limit and the ConfigMaps in its environment. */
export interface PodContainer {
  name: string;
  resources?: { limits?: Record<string, string> };
  env?: { name: string; valueFrom?: { configMapKeyRef?: { name?: string } } }[];
  envFrom?: { configMapRef?: { name?: string } }[];
}

export interface Pod {
  metadata: ObjectMeta & { deletionTimestamp?: string };
  spec?: { nodeName?: string; containers?: PodContainer[]; initContainers?: PodContainer[] };
  status?: {
    phase?: string;
    /** `Evicted` on a pod the kubelet pushed off its node. */
    reason?: string;
    conditions?: Condition[];
    containerStatuses?: ContainerStatus[];
    initContainerStatuses?: ContainerStatus[];
  };
}

export function podReady(pod: Pod): boolean {
  return condition(pod.status?.conditions, 'Ready')?.status === 'True';
}

const BROKEN_REASONS = new Set([
  'CrashLoopBackOff',
  'ImagePullBackOff',
  'ErrImagePull',
  'CreateContainerConfigError',
  'CreateContainerError',
  'InvalidImageName',
  'RunContainerError',
]);

const PENDING_GRACE_MS = 10 * 60_000;

/** The kubelet resets its back-off once a container ran this long: two shorter runs in a row are a crash loop. */
const STABLE_RUN_MS = 10 * 60_000;

/**
 * Whether a container that is not waiting right now is still in its crash
 * loop. Between two crashes it runs for a moment, and an issue that only
 * exists during the back-off would open and heal with every attempt and never
 * last long enough to be sent. It counts as recovered once it has run clearly
 * longer than the attempt before (at most STABLE_RUN_MS).
 */
function betweenCrashes(cs: ContainerStatus, now: Date): boolean {
  if (cs.restartCount < 2) {
    return false;
  }
  if (cs.state?.terminated) {
    return (cs.state.terminated.exitCode ?? 0) !== 0;
  }
  const last = cs.lastState?.terminated;
  const ran = Date.parse(last?.finishedAt ?? '') - Date.parse(last?.startedAt ?? '');
  const running = now.getTime() - Date.parse(cs.state?.running?.startedAt ?? '');
  return ran < STABLE_RUN_MS && running < Math.min(STABLE_RUN_MS, 1.5 * ran + 60_000);
}

interface Owner {
  /** CronJob and Job only from `podRunner`. */
  kind: WorkloadKind | 'Pod' | 'CronJob' | 'Job';
  name: string;
}

/** The workload a pod belongs to: a ReplicaSet's name is its Deployment's plus the pod-template-hash. */
export function podOwner(pod: Pod): Owner {
  const ref = pod.metadata.ownerReferences?.[0];
  if (ref?.kind === 'ReplicaSet') {
    const hash = pod.metadata.labels?.['pod-template-hash'];
    if (hash && ref.name.endsWith(`-${hash}`)) {
      return { kind: 'Deployment', name: ref.name.slice(0, -hash.length - 1) };
    }
  }
  if (ref?.kind === 'StatefulSet' || ref?.kind === 'DaemonSet') {
    return { kind: ref.kind, name: ref.name };
  }
  return { kind: 'Pod', name: pod.metadata.name };
}

/**
 * Like `podOwner`, and a Job's pod belongs to its CronJob, else to the Job:
 * every run makes a new pod, and an issue per pod would open anew with every run.
 */
function podRunner(pod: Pod, jobs: OwnedJob[]): Owner {
  const ref = pod.metadata.ownerReferences?.[0];
  if (ref?.kind !== 'Job') {
    return podOwner(pod);
  }
  const job = jobs.find((j) => j.metadata.name === ref.name && j.metadata.namespace === pod.metadata.namespace);
  const cron = job?.metadata.ownerReferences?.find((o) => o.kind === 'CronJob');
  return cron ? { kind: 'CronJob', name: cron.name } : { kind: 'Job', name: ref.name };
}

interface OwnedJob {
  metadata: ObjectMeta;
}

interface Finding {
  pod: Pod;
  reason: string;
  message: Text;
  container?: string;
  previous: boolean;
  /** The last run ended with OOMKilled: a restart cannot help, the limit has to grow. */
  oom?: { limit?: string };
  /** When the container's last run started (for the ConfigMap comparison). */
  lastStart?: string;
}

function findProblem(pod: Pod, now: Date): Finding | null {
  if (pod.status?.phase === 'Succeeded' || pod.metadata.deletionTimestamp) {
    return null;
  }
  const statuses = [...(pod.status?.initContainerStatuses ?? []), ...(pod.status?.containerStatuses ?? [])];
  for (const cs of statuses) {
    const waiting = cs.state?.waiting;
    const reason =
      waiting?.reason && BROKEN_REASONS.has(waiting.reason)
        ? waiting.reason
        : betweenCrashes(cs, now)
          ? 'CrashLoopBackOff'
          : undefined;
    if (reason) {
      const lastExit = cs.state?.terminated ?? cs.lastState?.terminated;
      const spec = [...(pod.spec?.initContainers ?? []), ...(pod.spec?.containers ?? [])].find(
        (c) => c.name === cs.name,
      );
      const oom = reason === 'CrashLoopBackOff' && lastExit?.reason === 'OOMKilled';
      return {
        pod,
        reason,
        message: oom
          ? spec?.resources?.limits?.memory
            ? t('pods.oom.cause', {
                container: cs.name,
                limit: spec.resources.limits.memory,
                restarts: cs.restartCount,
              })
            : t('pods.oom.noLimit', { container: cs.name, restarts: cs.restartCount })
          : t('pods.broken.cause', {
              message: waiting?.message?.replace(/\.?$/, '.'),
              exitReason: lastExit ? (lastExit.reason ?? 'Error') : undefined,
              exitCode: lastExit?.exitCode,
              restarts: cs.restartCount,
            }),
        container: cs.name,
        // Terminated just now: the crashed run is still the current one.
        previous: reason === 'CrashLoopBackOff' && cs.restartCount > 0 && !cs.state?.terminated,
        ...(oom ? { oom: { limit: spec?.resources?.limits?.memory } } : {}),
        lastStart: cs.state?.running?.startedAt ?? lastExit?.startedAt,
      };
    }
  }
  if (pod.status?.phase === 'Pending') {
    const created = Date.parse(pod.metadata.creationTimestamp ?? '');
    if (Number.isFinite(created) && now.getTime() - created > PENDING_GRACE_MS) {
      const scheduled = condition(pod.status?.conditions, 'PodScheduled');
      return {
        pod,
        reason: 'Pending',
        message: t('pods.pending.cause', { age: ageText(now.getTime() - created), message: scheduled?.message }),
        previous: false,
      };
    }
  }
  return null;
}

/** The ConfigMaps a container reads through env and envFrom (volume mounts update by themselves, so they do not count). */
export function envConfigMaps(pod: Pod, container: string | undefined): string[] {
  const c = [...(pod.spec?.initContainers ?? []), ...(pod.spec?.containers ?? [])].find((x) => x.name === container);
  if (!c) {
    return [];
  }
  const names = [
    ...(c.envFrom ?? []).map((e) => e.configMapRef?.name),
    ...(c.env ?? []).map((e) => e.valueFrom?.configMapKeyRef?.name),
  ];
  return [...new Set(names.filter((n): n is string => typeof n === 'string' && n.length > 0))];
}

/** A crash-looping container whose environment comes (partly) from ConfigMaps: what the check reads the metadata of. */
export interface ConfigMapQuestion {
  namespace: string;
  configMaps: string[];
  /** The container's last start; a ConfigMap changed after it was not in that run's environment. */
  since: string;
}

/** For every crash loop worth asking about: the ConfigMaps to read and the time to compare with. Keyed by pod. */
export function configMapQuestions(pods: Pod[], now: Date): Map<string, ConfigMapQuestion> {
  const out = new Map<string, ConfigMapQuestion>();
  for (const pod of pods) {
    const f = findProblem(pod, now);
    if (!f || f.reason !== 'CrashLoopBackOff' || f.oom || !f.lastStart) {
      continue;
    }
    const names = envConfigMaps(pod, f.container);
    if (names.length) {
      const ns = pod.metadata.namespace ?? 'default';
      out.set(`${ns}/${pod.metadata.name}`, { namespace: ns, configMaps: names.slice(0, 5), since: f.lastStart });
    }
  }
  return out;
}

/** The workloads (`<ns>/<kind>/<name>`) whose only trouble is pods that do not start, with why. */
export function pendingOnly(pods: Pod[], now: Date): Map<string, Text> {
  const out = new Map<string, Text>();
  const broken = new Set<string>();
  for (const pod of pods) {
    const f = findProblem(pod, now);
    if (f) {
      const owner = podOwner(pod);
      const key = `${pod.metadata.namespace ?? 'default'}/${owner.kind}/${owner.name}`;
      if (f.reason !== 'Pending') {
        broken.add(key);
      } else if (!out.has(key)) {
        out.set(key, f.message);
      }
    }
  }
  broken.forEach((key) => out.delete(key));
  return out;
}

/** One issue per broken workload, not per pod: three crashing replicas are one problem. `changed`: per pod, a ConfigMap of its environment changed after its last start. */
export function evaluatePods(
  pods: Pod[],
  now: Date,
  changed = new Map<string, string>(),
  jobs: OwnedJob[] = [],
): Issue[] {
  const byOwner = new Map<string, { owner: Owner; namespace: string; findings: Finding[] }>();
  for (const pod of pods) {
    const finding = findProblem(pod, now);
    if (!finding) {
      continue;
    }
    const owner = podRunner(pod, jobs);
    const namespace = pod.metadata.namespace ?? 'default';
    const key = `${namespace}/${owner.kind}/${owner.name}`;
    const entry = byOwner.get(key) ?? { owner, namespace, findings: [] };
    entry.findings.push(finding);
    byOwner.set(key, entry);
  }

  return [...byOwner.entries()].map(([key, { owner, namespace, findings }]) => {
    // A crash explains more than a pod that is merely waiting for a node.
    const first = findings.find((f) => f.reason !== 'Pending') ?? findings[0];
    const configMap = findings
      .map((f) => changed.get(`${namespace}/${f.pod.metadata.name}`))
      .find((n) => n !== undefined);
    const logs: IssueAction = {
      type: 'logs',
      namespace,
      pod: first.pod.metadata.name,
      container: first.container,
      previous: first.previous,
    };
    const actions: IssueAction[] = [];
    const run = owner.kind === 'CronJob' || owner.kind === 'Job';
    if (owner.kind !== 'Pod' && owner.kind !== 'CronJob' && owner.kind !== 'Job' && !first.oom) {
      const restart: IssueAction = { type: 'restart', kind: owner.kind, namespace, name: owner.name };
      if (configMap) {
        // The cause is known and gone: the restart is the fix, the logs come second.
        actions.push({ ...restart, changed: { kind: 'ConfigMap', name: configMap } }, logs);
      } else if (first.reason === 'CrashLoopBackOff') {
        // Without a known cause a restart only crashes again: the logs first.
        actions.push(logs, { ...restart, secondary: true });
      } else {
        actions.push(logs, restart);
      }
    } else {
      actions.push(logs);
    }
    return {
      id: `pods/${key}`,
      check: 'pods' as const,
      // A run that does not start is what a failed run is: a warning.
      severity: first.reason === 'Pending' || run ? ('warning' as const) : ('critical' as const),
      title: t(first.oom ? 'pods.oom.title' : 'pods.title', {
        workload: `${namespace}/${owner.name}`,
        reason: first.reason,
        pods: findings.length,
      }),
      cause: configMap ? t('pods.configChanged.cause', { name: configMap, cause: first.message }) : first.message,
      actions,
    };
  });
}

/** From this many restarts on, and on average at least one per RESTART_EVERY_MS of the pod's life. */
const MIN_RESTARTS = 3;
const RESTART_EVERY_MS = 6 * 3_600_000;

/**
 * Containers that keep dying, but run too long in between for a crash loop: a
 * memory leak, a liveness probe that fails now and then. Every restart looks
 * like a recovery, so nothing else reports them. Judged by the average over the
 * pod's life, since Kubernetes only keeps the last end; a run that ended with
 * the node (reason `Unknown`, exit code 255) is not the container's fault.
 */
export function evaluateRestarts(pods: Pod[], now: Date): Issue[] {
  const byOwner = new Map<string, Issue>();
  for (const pod of pods) {
    const age = now.getTime() - Date.parse(pod.metadata.creationTimestamp ?? '');
    if (!(age > 0) || pod.metadata.deletionTimestamp || findProblem(pod, now)) {
      continue;
    }
    for (const cs of pod.status?.containerStatuses ?? []) {
      const end = cs.lastState?.terminated;
      const ago = now.getTime() - Date.parse(end?.finishedAt ?? '');
      if (
        cs.restartCount < MIN_RESTARTS ||
        age / cs.restartCount > RESTART_EVERY_MS ||
        !(ago <= RESTART_EVERY_MS) ||
        !end?.exitCode ||
        end.exitCode === 255 ||
        end.reason === 'Unknown'
      ) {
        continue;
      }
      const owner = podOwner(pod);
      const ns = pod.metadata.namespace ?? 'default';
      const id = `pods/${ns}/${owner.kind}/${owner.name}/restarts`;
      if (!byOwner.has(id)) {
        byOwner.set(id, {
          id,
          check: 'pods',
          severity: 'warning',
          title: t('pods.restarts.title', { workload: `${ns}/${owner.name}`, n: cs.restartCount, age: ageText(age) }),
          cause: t('pods.restarts.cause', {
            container: cs.name,
            ago: ageText(ago),
            reason: end.reason ?? 'Error',
            exitCode: end.exitCode,
          }),
          actions: [{ type: 'logs', namespace: ns, pod: pod.metadata.name, container: cs.name, previous: true }],
        });
      }
    }
  }
  return [...byOwner.values()];
}

/** How long a pod may hang in Terminating on a lost node before force-deleting it is offered. */
const TERMINATING_GRACE_MS = 10 * 60_000;

/**
 * Pods stuck in Terminating whose node is NotReady or gone: the kubelet that
 * would confirm the end is not there, so the pod object stays, a StatefulSet
 * does not start its replacement and a Longhorn volume stays attached.
 */
export function evaluateStuckTerminating(
  pods: Pod[],
  nodes: { metadata: { name: string }; status?: { conditions?: Condition[] } }[],
  now: Date,
): Issue[] {
  const ready = new Map(
    nodes.map((n) => [n.metadata.name, condition(n.status?.conditions, 'Ready')?.status === 'True']),
  );
  const issues: Issue[] = [];
  for (const pod of pods) {
    const since = Date.parse(pod.metadata.deletionTimestamp ?? '');
    const node = pod.spec?.nodeName;
    if (!Number.isFinite(since) || !node || now.getTime() - since < TERMINATING_GRACE_MS || ready.get(node) === true) {
      continue;
    }
    const ns = pod.metadata.namespace ?? 'default';
    const owner = podOwner(pod);
    issues.push({
      id: `pods/terminating/${ns}/${pod.metadata.name}`,
      check: 'pods',
      severity: 'warning',
      title: t('pods.terminating.title', { pod: `${ns}/${pod.metadata.name}`, age: ageText(now.getTime() - since) }),
      cause: ready.has(node) ? t('pods.terminating.notReady', { node }) : t('pods.terminating.nodeGone', { node }),
      actions: [
        {
          type: 'force-delete-terminating',
          namespace: ns,
          pod: pod.metadata.name,
          ...(pod.metadata.uid ? { uid: pod.metadata.uid } : {}),
          node,
          ...(owner.kind === 'StatefulSet' ? { statefulSet: owner.name } : {}),
        },
      ],
    });
  }
  return issues;
}

/** Failed pods (evicted ones included) older than this are offered for cleanup. */
const CLEANUP_AFTER_MS = 60 * 60_000;

/**
 * Finished pods nobody needs: Failed (evicted, OOM-killed for good, an error)
 * and Succeeded ones whose Job is gone. Pods of a Job that still exists are
 * left alone: their logs belong to the Job, and the Job controller counts
 * them. One hint per namespace.
 */
export function evaluateFinishedPods(
  pods: Pod[],
  jobs: { metadata: { name: string; namespace?: string } }[],
  now: Date,
): Issue[] {
  const jobNames = new Set(jobs.map((j) => `${j.metadata.namespace ?? 'default'}/${j.metadata.name}`));
  const byNs = new Map<string, Pod[]>();
  for (const pod of pods) {
    const phase = pod.status?.phase;
    const ns = pod.metadata.namespace ?? 'default';
    if ((phase !== 'Failed' && phase !== 'Succeeded') || pod.metadata.deletionTimestamp) {
      continue;
    }
    const job = pod.metadata.ownerReferences?.find((o) => o.kind === 'Job');
    if (job ? jobNames.has(`${ns}/${job.name}`) : phase === 'Succeeded') {
      continue;
    }
    const created = Date.parse(pod.metadata.creationTimestamp ?? '');
    if (!Number.isFinite(created) || now.getTime() - created < CLEANUP_AFTER_MS) {
      continue;
    }
    byNs.set(ns, [...(byNs.get(ns) ?? []), pod]);
  }
  return [...byNs.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([ns, list]) => {
      list.sort((a, b) => (a.metadata.name < b.metadata.name ? -1 : 1));
      const names = list.map((p) => p.metadata.name);
      const offered = list.slice(0, 50);
      const uids = offered.map((p) => p.metadata.uid ?? '');
      const evicted = list.filter((p) => p.status?.reason === 'Evicted').length;
      return {
        id: `pods/finished/${ns}`,
        check: 'pods',
        severity: 'info' as const,
        title: t('pods.finished.title', { n: names.length, namespace: ns }),
        cause: t('pods.finished.cause', {
          evicted,
          others: names.length - evicted,
          names: names.slice(0, 3).join(', '),
          more: Math.max(0, names.length - 3),
        }),
        // At most 50 per issue: the next run offers the rest.
        actions: [
          {
            type: 'cleanup-pods' as const,
            namespace: ns,
            pods: offered.map((p) => p.metadata.name),
            ...(uids.some(Boolean) ? { uids } : {}),
          },
        ],
      };
    });
}
