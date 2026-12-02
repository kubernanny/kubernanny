import { podOwner, podReady } from '../checks/pods.check';
import { allWorkloads, readiness } from '../discovery/discovery';
import { FullNode, FullPod, Inventory, parseQuantity } from '../inventory/inventory';
import { holdsResources, podResources } from '../views/resources';

/**
 * "Would the cluster survive losing this node?", per node, from the
 * inventory alone (no extra read): what goes down with it, what data is only
 * there, whether etcd keeps its quorum, and whether the other nodes can take
 * its pods. A what-if, not a check: it raises no issue.
 */
export interface NodeRisk {
  node: string;
  ready: boolean;
  /**
   * critical: data goes offline (node-local, no replica elsewhere), etcd loses
   * its quorum, or the other nodes cannot take the pods; warning: workloads
   * with all replicas here are down until rescheduled (minutes), node-local
   * data with a replica elsewhere, or tight capacity; ok: nothing stops.
   */
  verdict: 'ok' | 'warning' | 'critical';
  /** Workloads whose every ready pod runs on this node: down until rescheduled (and longer when they also hold node-local data). */
  singlePoints: { namespace: string; kind: string; name: string; ready: number }[];
  /** Volumes on node-local storage used by pods on this node. `replicated`: the same owner has ready pods on other nodes (a CNPG replica). */
  localData: { namespace: string; pvc: string; storageClass: string; owner: string; replicated: boolean }[];
  /** etcd members after losing this node; null where the agent sees no etcd (k3s with SQLite, managed). */
  etcd: { members: number; after: number; quorum: boolean } | null;
  /** Memory and CPU requested by the pods that would move, against what the other ready nodes have free. */
  capacity: { memMove: number; memFree: number; cpuMoveMilli: number; cpuFreeMilli: number; fits: boolean };
}

/** Provisioners whose volumes live on one node's disk. */
export const LOCAL_PROVISIONERS = [
  'rancher.io/local-path',
  'openebs.io/local',
  'kubernetes.io/no-provisioner',
  'topolvm.io',
  'local.csi.openebs.io',
];

function cpuMilli(q: string | undefined): number {
  if (!q) {
    return 0;
  }
  return q.endsWith('m') ? Number(q.slice(0, -1)) : Number(q) * 1000;
}

function ownerKey(p: FullPod): string {
  const ref = p.metadata.ownerReferences?.[0];
  const o = podOwner(p);
  return `${p.metadata.namespace}/${o.kind === 'Pod' && ref ? `${ref.kind}/${ref.name}` : `${o.kind}/${o.name}`}`;
}

function isDaemonPod(p: FullPod): boolean {
  return p.metadata.ownerReferences?.[0]?.kind === 'DaemonSet';
}

function nodeReady(n: FullNode): boolean {
  return n.status?.conditions?.find((c) => c.type === 'Ready')?.status === 'True';
}

export function nodeRisks(inv: Inventory): NodeRisk[] {
  const local = new Set(
    inv.storageClasses.filter((sc) => LOCAL_PROVISIONERS.includes(sc.provisioner ?? '')).map((sc) => sc.metadata.name),
  );
  const pvcClass = new Map(
    inv.pvcs.map((c) => [`${c.metadata.namespace}/${c.metadata.name}`, c.spec?.storageClassName ?? '']),
  );
  const running = inv.pods.filter((p) => holdsResources(p) && !p.metadata.deletionTimestamp);
  const etcd = running.filter((p) => p.metadata.namespace === 'kube-system' && p.metadata.labels?.component === 'etcd');
  const readyNodes = inv.nodes.filter(nodeReady);

  // Free per node: allocatable minus what its pods request.
  const free = new Map<string, { mem: number; cpu: number }>();
  for (const n of inv.nodes) {
    const used = running.filter((p) => p.spec?.nodeName === n.metadata.name).map(podResources);
    free.set(n.metadata.name, {
      mem: parseQuantity(n.status?.allocatable?.memory) - used.reduce((s, r) => s + r.memRequest, 0),
      cpu: cpuMilli(n.status?.allocatable?.cpu) - used.reduce((s, r) => s + r.cpuRequestMilli, 0),
    });
  }

  return inv.nodes.map((n) => {
    const name = n.metadata.name;
    const here = running.filter((p) => p.spec?.nodeName === name);

    const singlePoints = allWorkloads(inv)
      .filter(({ kind }) => kind !== 'DaemonSet')
      .flatMap(({ kind, w }) => {
        const ns = w.metadata.namespace ?? 'default';
        const pods = running.filter((p) => {
          const o = podOwner(p);
          return p.metadata.namespace === ns && o.kind === kind && o.name === w.metadata.name && podReady(p);
        });
        const { desired } = readiness(kind, w);
        return desired > 0 && pods.length > 0 && pods.every((p) => p.spec?.nodeName === name)
          ? [{ namespace: ns, kind, name: w.metadata.name, ready: pods.length }]
          : [];
      });

    const localData: NodeRisk['localData'] = [];
    for (const p of here) {
      for (const v of p.spec?.volumes ?? []) {
        const claim = v.persistentVolumeClaim?.claimName;
        const sc = claim ? pvcClass.get(`${p.metadata.namespace}/${claim}`) : undefined;
        if (!claim || !sc || !local.has(sc)) {
          continue;
        }
        const owner = ownerKey(p);
        const replicated = running.some(
          (o) => o !== p && ownerKey(o) === owner && o.spec?.nodeName !== name && podReady(o),
        );
        localData.push({
          namespace: p.metadata.namespace ?? 'default',
          pvc: claim,
          storageClass: sc,
          owner: owner.split('/').slice(1).join('/'),
          replicated,
        });
      }
    }

    const members = etcd.length;
    const etcdRisk =
      members > 0
        ? (() => {
            const after = members - etcd.filter((p) => p.spec?.nodeName === name).length;
            return { members, after, quorum: after >= Math.floor(members / 2) + 1 };
          })()
        : null;

    const moving = here.filter((p) => !isDaemonPod(p)).map(podResources);
    const others = readyNodes.filter((o) => o.metadata.name !== name && !o.spec?.unschedulable);
    const memFree = others.reduce((s, o) => s + Math.max(0, free.get(o.metadata.name)?.mem ?? 0), 0);
    const cpuFree = others.reduce((s, o) => s + Math.max(0, free.get(o.metadata.name)?.cpu ?? 0), 0);
    const memMove = moving.reduce((s, r) => s + r.memRequest, 0);
    const cpuMove = moving.reduce((s, r) => s + r.cpuRequestMilli, 0);
    const capacity = {
      memMove,
      memFree,
      cpuMoveMilli: cpuMove,
      cpuFreeMilli: cpuFree,
      fits: memMove <= memFree && cpuMove <= cpuFree,
    };

    const critical = localData.some((d) => !d.replicated) || etcdRisk?.quorum === false || !capacity.fits;
    const warning = singlePoints.length > 0 || localData.length > 0 || memMove > memFree * 0.8;
    return {
      node: name,
      ready: nodeReady(n),
      verdict: critical ? 'critical' : warning ? 'warning' : 'ok',
      singlePoints,
      localData,
      etcd: etcdRisk,
      capacity,
    };
  });
}
