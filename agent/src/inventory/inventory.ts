import { namespaceWaitsFor } from '../checks/control-plane.check';
import type { Node } from '../checks/nodes.check';
import type { Pod } from '../checks/pods.check';
import { Condition, ObjectMeta } from '../checks/types';
import { KubeClient } from '../kube/kube-client';
import { ClusterCache, EVENT_MAX_AGE_MS, EVENT_MAX_ITEMS, podKey, WatchedKind } from './cluster-cache';
import { eventTime } from './strip';

export interface PodSpecLite {
  nodeName?: string;
  containers?: {
    name: string;
    image: string;
    resources?: { requests?: Record<string, string>; limits?: Record<string, string> };
  }[];
  initContainers?: { name: string; image: string }[];
  volumes?: { name: string; persistentVolumeClaim?: { claimName: string } }[];
}

export interface FullPod extends Pod {
  spec?: PodSpecLite;
  status?: Pod['status'] & { podIP?: string; startTime?: string };
}

export interface FullNode extends Node {
  metadata: ObjectMeta;
  spec?: { unschedulable?: boolean; taints?: { key: string; effect: string; value?: string }[] };
  status?: Node['status'] & {
    capacity?: Record<string, string>;
    allocatable?: Record<string, string>;
    addresses?: { type: string; address: string }[];
    nodeInfo?: {
      kubeletVersion?: string;
      osImage?: string;
      kernelVersion?: string;
      containerRuntimeVersion?: string;
      architecture?: string;
    };
  };
}

export interface LabelSelector {
  matchLabels?: Record<string, string>;
  matchExpressions?: { key: string; operator: string; values?: string[] }[];
}

/** Whether `labels` match a Kubernetes label selector; an unknown operator does not match. */
export function selects(selector: LabelSelector, labels: Record<string, string> | undefined): boolean {
  const l = labels ?? {};
  return (
    Object.entries(selector.matchLabels ?? {}).every(([k, v]) => l[k] === v) &&
    (selector.matchExpressions ?? []).every((e) => {
      switch (e.operator) {
        case 'In':
          return k(e.key) && (e.values ?? []).includes(l[e.key]!);
        case 'NotIn':
          return !k(e.key) || !(e.values ?? []).includes(l[e.key]!);
        case 'Exists':
          return k(e.key);
        case 'DoesNotExist':
          return !k(e.key);
        default:
          return false;
      }
    })
  );
  function k(key: string): boolean {
    return Object.hasOwn(l, key);
  }
}

export interface Workload {
  metadata: ObjectMeta & { generation?: number };
  spec?: {
    replicas?: number;
    selector?: LabelSelector;
    template?: {
      metadata?: { labels?: Record<string, string>; annotations?: Record<string, string> };
      spec?: PodSpecLite;
    };
  };
  status?: {
    replicas?: number;
    readyReplicas?: number;
    availableReplicas?: number;
    updatedReplicas?: number;
    observedGeneration?: number;
    desiredNumberScheduled?: number;
    numberReady?: number;
    numberUnavailable?: number;
    conditions?: Condition[];
  };
}

export interface Job {
  metadata: ObjectMeta;
  status?: {
    succeeded?: number;
    failed?: number;
    startTime?: string;
    completionTime?: string;
    conditions?: Condition[];
  };
}

export interface CronJob {
  metadata: ObjectMeta;
  spec?: {
    schedule?: string;
    suspend?: boolean;
    concurrencyPolicy?: string;
    startingDeadlineSeconds?: number;
    jobTemplate?: {
      spec?: {
        template?: {
          metadata?: { labels?: Record<string, string>; annotations?: Record<string, string> };
          spec?: PodSpecLite;
        };
      };
    };
  };
  status?: { lastScheduleTime?: string; lastSuccessfulTime?: string };
}

export interface Service {
  metadata: ObjectMeta;
  spec?: {
    type?: string;
    selector?: Record<string, string>;
    ports?: { name?: string; port: number; targetPort?: number | string; protocol?: string }[];
    clusterIP?: string;
  };
  status?: { loadBalancer?: { ingress?: { ip?: string; hostname?: string }[] } };
}

export interface Ingress {
  metadata: ObjectMeta;
  /** Where the ingress controller answers for it. */
  status?: { loadBalancer?: { ingress?: { ip?: string; hostname?: string }[] } };
  spec?: {
    ingressClassName?: string;
    tls?: { hosts?: string[]; secretName?: string }[];
    rules?: {
      host?: string;
      http?: {
        paths?: {
          path?: string;
          backend?: { service?: { name: string; port?: { number?: number; name?: string } } };
        }[];
      };
    }[];
  };
}

/** Gateway API HTTPRoute (gateway.networking.k8s.io). */
export interface HttpRoute {
  metadata: ObjectMeta;
  spec?: {
    hostnames?: string[];
    rules?: { backendRefs?: { name: string; namespace?: string; port?: number; kind?: string }[] }[];
  };
}

/** Traefik's own IngressRoute CRD (traefik.io, formerly traefik.containo.us). */
export interface IngressRoute {
  metadata: ObjectMeta;
  spec?: {
    entryPoints?: string[];
    routes?: {
      match?: string;
      services?: { name: string; namespace?: string; port?: number | string; kind?: string }[];
    }[];
    tls?: unknown;
  };
}

export interface Pvc {
  metadata: ObjectMeta;
  spec?: {
    storageClassName?: string;
    accessModes?: string[];
    volumeName?: string;
    resources?: { requests?: { storage?: string } };
  };
  status?: { phase?: string; capacity?: { storage?: string } };
}

export interface StorageClass {
  metadata: ObjectMeta;
  provisioner?: string;
  reclaimPolicy?: string;
  allowVolumeExpansion?: boolean;
}

export interface KubeEvent {
  metadata: ObjectMeta;
  type?: string;
  reason?: string;
  message?: string;
  count?: number;
  lastTimestamp?: string;
  eventTime?: string;
  firstTimestamp?: string;
  involvedObject?: { kind?: string; name?: string; namespace?: string };
  series?: { count?: number; lastObservedTime?: string };
}

export interface Usage {
  cpuMilli: number;
  memBytes: number;
}

export interface TerminatingNamespace {
  name: string;
  /** ms */
  since: number;
  waitsFor?: string;
}

interface Namespace {
  metadata: ObjectMeta & { deletionTimestamp?: string };
  status?: { conditions?: Condition[] };
}

/** Everything one run reads from the API, once. Checks, discovery and the detail views all derive from it. */
export interface Inventory {
  at: Date;
  version: { gitVersion?: string; platform?: string } | null;
  groups: Set<string>;
  namespaces: string[];
  /** Namespaces being deleted: since when, and what Kubernetes says it still waits for. Absent in tests. */
  terminatingNamespaces?: TerminatingNamespace[];
  nodes: FullNode[];
  pods: FullPod[];
  deployments: Workload[];
  statefulsets: Workload[];
  daemonsets: Workload[];
  jobs: Job[];
  cronjobs: CronJob[];
  services: Service[];
  ingresses: Ingress[];
  httpRoutes: HttpRoute[];
  ingressRoutes: IngressRoute[];
  pvcs: Pvc[];
  storageClasses: StorageClass[];
  events: KubeEvent[];
  /**
   * When pods began shutting down (`namespace/name` to ms): from the watch, which keeps them after the
   * pod is gone, and from the pods listed now that carry a deletionTimestamp. Absent in tests.
   */
  podShutdowns?: ReadonlyMap<string, number>;
  /** null when metrics-server is not installed. */
  nodeUsage: Map<string, Usage> | null;
  podUsage: Map<string, Usage> | null;
  /**
   * Kinds whose read failed in this run (timeout, 429, 5xx, 403 after an RBAC
   * change). Their lists hold the last known objects instead, so issues do
   * not vanish (and no "resolved" goes out) because of a failed read, and
   * the modules that read them report `error`, which keeps the light from
   * turning green. A kind that does not exist (404) is not stale: it is empty.
   */
  stale: InventoryKind[];
}

/** The lists of an inventory that come from the API, by name. */
export type InventoryKind = WatchedKind | 'httpRoutes' | 'ingressRoutes';

// ---- quantities ----

const BIN: Record<string, number> = { Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50, Ei: 2 ** 60 };
const DEC: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  '': 1,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
};

/** Kubernetes quantity ("1536Mi", "250m", "2", "1.5Gi") to a plain number of base units. */
export function parseQuantity(q: string | undefined): number {
  if (!q) {
    return 0;
  }
  const m = /^([0-9.]+)([a-zA-Z]*)$/.exec(q.trim());
  if (!m) {
    return 0;
  }
  const value = Number(m[1]);
  const unit = m[2];
  if (unit in BIN) {
    return value * BIN[unit];
  }
  return value * (DEC[unit] ?? 1);
}

export const cpuMilli = (q: string | undefined) => Math.round(parseQuantity(q) * 1000);

// ---- gathering ----

interface MetricsItem {
  metadata: ObjectMeta;
  usage?: { cpu?: string; memory?: string };
  containers?: { usage?: { cpu?: string; memory?: string } }[];
}

export interface GatherOptions {
  /** The watch caches; a kind whose cache is current is read from memory, the rest is listed. */
  cache?: ClusterCache | null;
  /** The last inventory, whose objects stand in for a kind that cannot be read now. */
  previous?: Inventory | null;
}

/** Newest first, at most EVENT_MAX_ITEMS, none older than EVENT_MAX_AGE_MS: the same bound with or without a watch. */
function boundEvents(events: KubeEvent[], now: Date): KubeEvent[] {
  const fresh = events.filter((e) => now.getTime() - eventTime(e) <= EVENT_MAX_AGE_MS);
  return fresh.length <= EVENT_MAX_ITEMS
    ? fresh
    : fresh.sort((a, b) => eventTime(b) - eventTime(a)).slice(0, EVENT_MAX_ITEMS);
}

export async function gatherInventory(kube: KubeClient, now: Date, options: GatherOptions = {}): Promise<Inventory> {
  const { cache, previous } = options;
  const stale: InventoryKind[] = [];
  const [groupList, version] = await Promise.all([
    kube.get<{ groups?: { name: string }[] }>('/apis'),
    kube.get<{ gitVersion?: string; platform?: string }>('/version').catch(() => null),
  ]);
  const groups = new Set((groupList.groups ?? []).map((g) => g.name));
  groups.add('');

  /**
   * One kind: from its watch cache when that is current, else listed. A
   * failed list of a required kind fails the run (the cluster counts as
   * unreachable); of any other kind it marks the kind stale and keeps the
   * last known objects.
   */
  async function read<T>(kind: InventoryKind, path: string, last: T[] | undefined, required = false): Promise<T[]> {
    const watched = cache && kind !== 'httpRoutes' && kind !== 'ingressRoutes' ? cache.get(kind) : null;
    if (watched?.usable) {
      return watched.items() as unknown as T[];
    }
    try {
      return (await kube.list<T>(path)) ?? [];
    } catch (err) {
      if (required) {
        throw err;
      }
      stale.push(kind);
      return last ?? (watched?.items() as unknown as T[] | undefined) ?? [];
    }
  }

  // Core lists must work, the rest may be missing (404: empty) or fail (stale: the last known objects).
  const [nodes, pods] = await Promise.all([
    read<FullNode>('nodes', '/api/v1/nodes', previous?.nodes, true),
    read<FullPod>('pods', '/api/v1/pods', previous?.pods, true),
  ]);
  const lastNamespaces = previous?.namespaces.map((name) => ({ metadata: { name } }));
  const [
    namespaces,
    deployments,
    statefulsets,
    daemonsets,
    jobs,
    cronjobs,
    services,
    ingresses,
    httpRoutes,
    ingressRoutes,
    pvcs,
    storageClasses,
    events,
    nodeMetrics,
    podMetrics,
  ] = await Promise.all([
    read<Namespace>('namespaces', '/api/v1/namespaces', lastNamespaces),
    read<Workload>('deployments', '/apis/apps/v1/deployments', previous?.deployments),
    read<Workload>('statefulsets', '/apis/apps/v1/statefulsets', previous?.statefulsets),
    read<Workload>('daemonsets', '/apis/apps/v1/daemonsets', previous?.daemonsets),
    read<Job>('jobs', '/apis/batch/v1/jobs', previous?.jobs),
    read<CronJob>('cronjobs', '/apis/batch/v1/cronjobs', previous?.cronjobs),
    read<Service>('services', '/api/v1/services', previous?.services),
    read<Ingress>('ingresses', '/apis/networking.k8s.io/v1/ingresses', previous?.ingresses),
    groups.has('gateway.networking.k8s.io')
      ? read<HttpRoute>('httpRoutes', '/apis/gateway.networking.k8s.io/v1/httproutes', previous?.httpRoutes)
      : Promise.resolve([] as HttpRoute[]),
    groups.has('traefik.io')
      ? read<IngressRoute>('ingressRoutes', '/apis/traefik.io/v1alpha1/ingressroutes', previous?.ingressRoutes)
      : groups.has('traefik.containo.us')
        ? read<IngressRoute>(
            'ingressRoutes',
            '/apis/traefik.containo.us/v1alpha1/ingressroutes',
            previous?.ingressRoutes,
          )
        : Promise.resolve([] as IngressRoute[]),
    read<Pvc>('pvcs', '/api/v1/persistentvolumeclaims', previous?.pvcs),
    read<StorageClass>('storageClasses', '/apis/storage.k8s.io/v1/storageclasses', previous?.storageClasses),
    read<KubeEvent>('events', '/api/v1/events?fieldSelector=type%3DWarning', previous?.events),
    groups.has('metrics.k8s.io')
      ? kube.list<MetricsItem>('/apis/metrics.k8s.io/v1beta1/nodes').catch(() => null)
      : Promise.resolve(null),
    groups.has('metrics.k8s.io')
      ? kube.list<MetricsItem>('/apis/metrics.k8s.io/v1beta1/pods').catch(() => null)
      : Promise.resolve(null),
  ]);
  const nodeUsage = nodeMetrics
    ? new Map(
        nodeMetrics.map((m) => [
          m.metadata.name,
          { cpuMilli: cpuMilli(m.usage?.cpu), memBytes: parseQuantity(m.usage?.memory) },
        ]),
      )
    : null;
  const podUsage = podMetrics
    ? new Map(
        podMetrics.map((m) => {
          let cpu = 0;
          let mem = 0;
          for (const c of m.containers ?? []) {
            cpu += cpuMilli(c.usage?.cpu);
            mem += parseQuantity(c.usage?.memory);
          }
          return [`${m.metadata.namespace}/${m.metadata.name}`, { cpuMilli: cpu, memBytes: mem }];
        }),
      )
    : null;

  return {
    at: now,
    version,
    groups,
    namespaces: namespaces.map((n) => n.metadata.name),
    // A failed read leaves only the last names: what was being deleted then stays known.
    terminatingNamespaces: stale.includes('namespaces')
      ? (previous?.terminatingNamespaces ?? [])
      : namespaces
          .filter((n) => n.metadata.deletionTimestamp)
          .map((n) => ({
            name: n.metadata.name,
            since: Date.parse(n.metadata.deletionTimestamp!),
            waitsFor: namespaceWaitsFor(n.status?.conditions),
          })),
    nodes,
    pods,
    deployments,
    statefulsets,
    daemonsets,
    jobs,
    cronjobs,
    services,
    ingresses,
    httpRoutes,
    ingressRoutes,
    pvcs,
    storageClasses,
    events: boundEvents(events, now),
    podShutdowns: shutdownsOf(pods, cache?.podShutdowns(now.getTime())),
    nodeUsage,
    podUsage,
    stale,
  };
}

export function emptyInventory(now: Date): Inventory {
  return {
    at: now,
    version: null,
    groups: new Set(['']),
    namespaces: [],
    nodes: [],
    pods: [],
    deployments: [],
    statefulsets: [],
    daemonsets: [],
    jobs: [],
    cronjobs: [],
    services: [],
    ingresses: [],
    httpRoutes: [],
    ingressRoutes: [],
    pvcs: [],
    storageClasses: [],
    events: [],
    nodeUsage: null,
    podUsage: null,
    stale: [],
  };
}

/** The watch's shutdown times, plus every listed pod with a deletionTimestamp (the cache may not be running). */
export function shutdownsOf(
  pods: FullPod[],
  watched: ReadonlyMap<string, number> | undefined,
): ReadonlyMap<string, number> {
  const out = new Map(watched ?? []);
  for (const p of pods) {
    const at = Date.parse((p.metadata as { deletionTimestamp?: string }).deletionTimestamp ?? '');
    const key = podKey(p.metadata.namespace, p.metadata.name);
    if (Number.isFinite(at) && !out.has(key)) {
      out.set(key, at);
    }
  }
  return out;
}
