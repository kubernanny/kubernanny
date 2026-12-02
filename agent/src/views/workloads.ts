/** The Workloads tab: every Deployment, StatefulSet and DaemonSet with its pods, images, restarts and resource use. */
import { ArgoApplication, isAutomated } from '../checks/argocd.check';
import { podOwner, podReady } from '../checks/pods.check';
import { allWorkloads, Detected, imagesOf, readiness } from '../discovery/discovery';
import { FullPod, Inventory, parseQuantity, Workload } from '../inventory/inventory';
import type { RunData } from '../modules/types';
import { Health } from './health';
import { addResources, holdsResources, NO_RESOURCES, podResources } from './resources';

export interface WorkloadView {
  kind: string;
  namespace: string;
  name: string;
  ready: number;
  desired: number;
  health: Health;
  component?: string;
  images: string[];
  restarts: number;
  createdAt?: string;
  cpuMilli: number | null;
  memBytes: number | null;
  /** Requests and limits of the pods that hold resources; a limit is null when no container sets one. */
  resources: {
    cpuRequestMilli: number;
    cpuLimitMilli: number | null;
    memRequest: number;
    memLimit: number | null;
    cpuUnlimited: number;
    memUnlimited: number;
  };
  /**
   * The revision its pods run: the Deployment's revision number, and since
   * when the oldest pod of the newest revision runs (≈ when it was rolled
   * out; a node reboot that replaced every pod moves it). `current` of
   * `total` pods run it; fewer during a rollout.
   */
  revision?: { number?: string; since?: string; current: number; total: number };
  /** The Argo CD app that manages it (from the app's `status.resources`), with its sync state. */
  argocd?: ArgoState;
  /** The most recent restart of any of its containers, with why it ended. */
  lastRestart?: Termination & { pod: string; container: string };
  pods: {
    name: string;
    node?: string;
    phase?: string;
    ready: boolean;
    restarts: number;
    /** When the pod started (`status.startTime`, else its creation). */
    startedAt?: string;
    containers: ContainerView[];
  }[];
}

export interface ArgoState {
  app: string;
  namespace: string;
  /** Synced, OutOfSync, Unknown. */
  sync: string;
  automated: boolean;
  /** A change in Git is waiting: OutOfSync (manual: ready to sync; automated: should sync by itself). */
  pending: boolean;
  /** When the last sync ended (`operationState.finishedAt`, else the newest history entry). */
  lastSyncAt?: string;
  lastSyncPhase?: string;
  /** The deployed revision, short (a Git commit's first 7 characters, or a chart version). */
  revision?: string;
}

/** Which app manages which workload: `<ns>/<kind>/<name>` → its state. */
export function argoStates(apps: ArgoApplication[]): Map<string, ArgoState> {
  const out = new Map<string, ArgoState>();
  for (const app of apps) {
    const history = app.status?.history ?? [];
    const newest = history[history.length - 1];
    const op = app.status?.operationState;
    const revision = app.status?.sync?.revision ?? newest?.revision;
    const state: ArgoState = {
      app: app.metadata.name,
      namespace: app.metadata.namespace ?? 'argocd',
      sync: app.status?.sync?.status ?? 'Unknown',
      automated: isAutomated(app),
      pending: app.status?.sync?.status === 'OutOfSync',
      ...((op?.finishedAt ?? newest?.deployedAt) ? { lastSyncAt: op?.finishedAt ?? newest?.deployedAt } : {}),
      ...(op?.phase ? { lastSyncPhase: op.phase } : {}),
      ...(revision ? { revision: /^[0-9a-f]{40}$/.test(revision) ? revision.slice(0, 7) : revision.slice(0, 40) } : {}),
    };
    for (const r of app.status?.resources ?? []) {
      if (r.kind === 'Deployment' || r.kind === 'StatefulSet' || r.kind === 'DaemonSet') {
        out.set(`${r.namespace ?? ''}/${r.kind}/${r.name}`, state);
      }
    }
  }
  return out;
}

/** The newest revision among a workload's pods and since when its oldest pod runs. */
export function revisionOf(kind: string, w: Workload, pods: FullPod[]): WorkloadView['revision'] {
  const label = kind === 'Deployment' ? 'pod-template-hash' : 'controller-revision-hash';
  const number =
    kind === 'Deployment'
      ? (w.metadata as { annotations?: Record<string, string> }).annotations?.['deployment.kubernetes.io/revision']
      : undefined;
  const live = pods.filter((p) => !p.metadata.deletionTimestamp && p.metadata.labels?.[label]);
  if (live.length === 0) {
    return number ? { number, current: 0, total: pods.length } : undefined;
  }
  // The revision of the newest pod is the one being rolled out (or rolled out).
  const newest = [...live].sort((a, b) =>
    (b.metadata.creationTimestamp ?? '').localeCompare(a.metadata.creationTimestamp ?? ''),
  )[0]!;
  const hash = newest.metadata.labels![label];
  const same = live.filter((p) => p.metadata.labels?.[label] === hash);
  const since = same
    .map((p) => p.metadata.creationTimestamp ?? '')
    .filter(Boolean)
    .sort()[0];
  return {
    ...(number ? { number } : {}),
    ...(since ? { since } : {}),
    current: same.length,
    total: live.length,
  };
}

/** How a container's previous run ended (`lastState.terminated`). */
export interface Termination {
  reason?: string;
  exitCode?: number;
  signal?: number;
  finishedAt?: string;
  /** The container's memory limit, set when the run was OOMKilled, so the app can name it. */
  memLimit?: number;
}

export interface ContainerView {
  name: string;
  ready: boolean;
  restarts: number;
  /** Why it waits right now (CrashLoopBackOff, ImagePullBackOff). */
  waiting?: string;
  lastTermination?: Termination;
}

interface ContainerStatusFull {
  name: string;
  ready: boolean;
  restartCount: number;
  state?: { waiting?: { reason?: string } };
  lastState?: { terminated?: { reason?: string; exitCode?: number; signal?: number; finishedAt?: string } };
}

/** The containers of a pod with the end of their last run; the memory limit next to an OOMKilled one. */
export function containerViews(pod: FullPod): ContainerView[] {
  const statuses = (pod.status?.containerStatuses ?? []) as ContainerStatusFull[];
  return statuses.map((c) => {
    const term = c.lastState?.terminated;
    const limit = pod.spec?.containers?.find((s) => s.name === c.name)?.resources?.limits?.memory;
    const lastTermination: Termination | undefined = term
      ? {
          ...(term.reason ? { reason: term.reason } : {}),
          ...(term.exitCode !== undefined ? { exitCode: term.exitCode } : {}),
          ...(term.signal !== undefined ? { signal: term.signal } : {}),
          ...(term.finishedAt ? { finishedAt: term.finishedAt } : {}),
          ...(term.reason === 'OOMKilled' && limit ? { memLimit: parseQuantity(limit) } : {}),
        }
      : undefined;
    return {
      name: c.name,
      ready: c.ready,
      restarts: c.restartCount,
      ...(c.state?.waiting?.reason ? { waiting: c.state.waiting.reason } : {}),
      ...(lastTermination ? { lastTermination } : {}),
    };
  });
}

export function buildWorkloads(
  inv: Inventory,
  detected: Detected[],
  data: Pick<RunData, 'argocdApps'> = {},
): WorkloadView[] {
  const argo = argoStates(data.argocdApps ?? []);
  const componentOf = new Map<string, string>();
  for (const d of detected) {
    for (const w of d.workloads) {
      componentOf.set(`${w.namespace}/${w.kind}/${w.name}`, d.entry.name);
    }
  }
  const podsByOwner = new Map<string, typeof inv.pods>();
  for (const p of inv.pods) {
    const o = podOwner(p);
    const key = `${p.metadata.namespace}/${o.kind}/${o.name}`;
    podsByOwner.set(key, [...(podsByOwner.get(key) ?? []), p]);
  }
  return allWorkloads(inv)
    .map(({ kind, w }) => {
      const ns = w.metadata.namespace ?? 'default';
      const key = `${ns}/${kind}/${w.metadata.name}`;
      const { ready, desired } = readiness(kind, w);
      const pods = podsByOwner.get(key) ?? [];
      let cpu: number | null = inv.podUsage ? 0 : null;
      let mem: number | null = inv.podUsage ? 0 : null;
      for (const p of pods) {
        const u = inv.podUsage?.get(`${p.metadata.namespace}/${p.metadata.name}`);
        if (u && cpu !== null && mem !== null) {
          cpu += u.cpuMilli;
          mem += u.memBytes;
        }
      }
      const restarts = pods.reduce(
        (s, p) => s + (p.status?.containerStatuses ?? []).reduce((x, c) => x + c.restartCount, 0),
        0,
      );
      const res = pods.filter(holdsResources).map(podResources).reduce(addResources, NO_RESOURCES);
      const podViews = pods.map((p) => ({
        name: p.metadata.name,
        node: p.spec?.nodeName,
        phase: p.status?.phase,
        ready: podReady(p),
        restarts: (p.status?.containerStatuses ?? []).reduce((x, c) => x + c.restartCount, 0),
        ...((p.status?.startTime ?? p.metadata.creationTimestamp)
          ? { startedAt: p.status?.startTime ?? p.metadata.creationTimestamp }
          : {}),
        containers: containerViews(p),
      }));
      let lastRestart: WorkloadView['lastRestart'];
      for (const p of podViews) {
        for (const c of p.containers) {
          const at = c.lastTermination?.finishedAt;
          if (c.restarts > 0 && at && (!lastRestart?.finishedAt || at > lastRestart.finishedAt)) {
            lastRestart = { ...c.lastTermination, pod: p.name, container: c.name };
          }
        }
      }
      const revision = revisionOf(kind, w, pods);
      const health: Health = desired > 0 && ready === 0 ? 'critical' : ready < desired ? 'warning' : 'ok';
      return {
        kind,
        namespace: ns,
        name: w.metadata.name,
        ready,
        desired,
        health,
        component: componentOf.get(key),
        images: [...new Set(imagesOf(w))],
        restarts,
        createdAt: w.metadata.creationTimestamp,
        cpuMilli: cpu,
        memBytes: mem,
        resources: {
          cpuRequestMilli: res.cpuRequestMilli,
          cpuLimitMilli: res.cpuLimitMilli > 0 ? res.cpuLimitMilli : null,
          memRequest: res.memRequest,
          memLimit: res.memLimit > 0 ? res.memLimit : null,
          cpuUnlimited: res.cpuUnlimited,
          memUnlimited: res.memUnlimited,
        },
        ...(revision ? { revision } : {}),
        ...(argo.get(key) ? { argocd: argo.get(key) } : {}),
        ...(lastRestart ? { lastRestart } : {}),
        pods: podViews,
      };
    })
    .sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name));
}
