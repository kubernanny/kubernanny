import { raw, t, Text } from '../i18n/text';
import type { FullPod, Inventory, KubeEvent, Workload } from '../inventory/inventory';
import { eventTime } from '../inventory/strip';
import { podOwner, podReady } from './pods.check';
import { ageText, condition, WorkloadKind } from './types';

/** Kubernetes repeats a failing step within a few minutes; an older event is about something that is over. */
const EVENT_WINDOW_MS = 30 * 60_000;
const MAX_REASON = 500;

/** Warning events of a pod that say why it does not get ready, the most telling first. */
const POD_REASONS = [
  'FailedScheduling',
  'FailedAttachVolume',
  'FailedMount',
  'FailedCreatePodSandBox',
  'Unhealthy',
] as const;

/** The part of a ReplicaSet's name after its Deployment's: Kubernetes' safe alphabet, so `web-api-…` is not taken for `web`. */
const TEMPLATE_HASH = /^[bcdfghjklmnpqrstvwxz2456789]{5,10}$/;

function text(message: string | undefined): Text | undefined {
  // "Readiness probe failed: " without output ends in a colon.
  const m = message?.replace(/^\(combined from similar events\): /, '').replace(/[\s:]+$/, '');
  return m ? raw(m.length > MAX_REASON ? `${m.slice(0, MAX_REASON)}…` : m) : undefined;
}

function newest(events: KubeEvent[]): KubeEvent | undefined {
  return events.reduce<KubeEvent | undefined>((a, b) => (a && eventTime(a) >= eventTime(b) ? a : b), undefined);
}

function createsFor(kind: WorkloadKind, name: string, e: KubeEvent): boolean {
  const o = e.involvedObject;
  if (kind !== 'Deployment') {
    return o?.kind === kind && o.name === name;
  }
  return (
    o?.kind === 'ReplicaSet' &&
    o.name?.startsWith(`${name}-`) === true &&
    TEMPLATE_HASH.test(o.name.slice(name.length + 1))
  );
}

/**
 * Why a workload is short of ready pods, in Kubernetes' own words where it
 * has some: "no replica is ready" is what the person already sees. Two
 * places know it. The controller, when it may not even create the pods (a
 * quota, a missing ServiceAccount, an admission webhook nobody answers): then
 * there is no pod to look at. Else the pods: not placed, a volume or Secret
 * missing, a failing probe, an init container that never ends, their node
 * gone. Undefined when nothing says so.
 */
export function notReadyReason(inv: Inventory, kind: WorkloadKind, w: Workload, desired: number): Text | undefined {
  const ns = w.metadata.namespace ?? 'default';
  const name = w.metadata.name;
  const fresh = inv.events.filter(
    (e) =>
      (e.involvedObject?.namespace ?? e.metadata.namespace) === ns && inv.at.getTime() - eventTime(e) < EVENT_WINDOW_MS,
  );
  const pods = inv.pods.filter((p) => {
    const owner = podOwner(p);
    return (
      (p.metadata.namespace ?? 'default') === ns &&
      owner.kind === kind &&
      owner.name === name &&
      !p.metadata.deletionTimestamp &&
      p.status?.phase !== 'Failed' &&
      p.status?.phase !== 'Succeeded'
    );
  });

  if (pods.length < desired) {
    const refused = condition(w.status?.conditions, 'ReplicaFailure');
    const why =
      text(newest(fresh.filter((e) => e.reason === 'FailedCreate' && createsFor(kind, name, e)))?.message) ??
      (refused?.status === 'True' ? text(refused.message) : undefined);
    if (why) {
      return t('workloads.notCreated', { message: why });
    }
  }

  const waiting = pods.filter((p) => !podReady(p));
  for (const pod of waiting) {
    const why = podReason(inv, pod, fresh);
    if (why) {
      return why;
    }
  }
  return undefined;
}

function podReason(inv: Inventory, pod: FullPod, events: KubeEvent[]): Text | undefined {
  const scheduled = condition(pod.status?.conditions, 'PodScheduled');
  if (scheduled?.status === 'False') {
    const why = text(scheduled.message);
    return why && t('workloads.notScheduled', { message: why });
  }
  const node = inv.nodes.find((n) => n.metadata.name === pod.spec?.nodeName);
  if (node && condition(node.status?.conditions, 'Ready')?.status !== 'True') {
    return t('workloads.nodeNotReady', { pod: pod.metadata.name, node: node.metadata.name });
  }
  const own = events.filter((e) => e.involvedObject?.kind === 'Pod' && e.involvedObject.name === pod.metadata.name);
  for (const reason of POD_REASONS) {
    const why = text(newest(own.filter((e) => e.reason === reason))?.message);
    if (why) {
      return t('workloads.podWaits', { pod: pod.metadata.name, message: why });
    }
  }
  const init = pod.status?.initContainerStatuses?.find((c) => c.state?.running && !c.ready);
  const since = Date.parse(init?.state?.running?.startedAt ?? '');
  return init && Number.isFinite(since)
    ? t('workloads.initRuns', { container: init.name, age: ageText(inv.at.getTime() - since) })
    : undefined;
}
