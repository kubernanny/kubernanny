import { Detected, distribution } from '../discovery/discovery';
import { t, Text } from '../i18n/text';
import type { Inventory } from '../inventory/inventory';
import { KUBERNETES_EOL } from '../modules/kubernetes-support/releases';
import type { IssueView } from '../status/snapshot';
import { CompatRow, componentCompat } from './compat';
import { NodeRisk } from './resilience';

/**
 * "Am I ready for the next Kubernetes minor?": a checklist from what the run
 * already knows. Upgrades of RKE2, k3s and kubeadm drain one node after the
 * other, so most items are about what a drain does to the cluster.
 */
export interface UpgradeCheck {
  current: string | null;
  next: string | null;
  distribution: string;
  verdict: 'ok' | 'warning' | 'critical';
  items: UpgradeItem[];
}

export interface UpgradeItem {
  id: string;
  status: 'ok' | 'warning' | 'critical' | 'unknown';
  title: Text;
  detail: Text;
  /** What is affected, at most ten names. */
  names?: string[];
}

function minorOf(v: string | undefined): number | null {
  const m = /^v?(\d+)\.(\d+)/.exec(v ?? '');
  return m ? Number(m[2]) : null;
}

const top = (names: string[]) => [...new Set(names)].slice(0, 10);

export function upgradeCheck(
  inv: Inventory,
  issues: IssueView[],
  risks: NodeRisk[],
  detected: Detected[] = [],
  now = new Date(),
  prometheus = true,
): UpgradeCheck {
  const version = inv.version?.gitVersion;
  const minor = minorOf(version);
  const next = minor === null ? null : `1.${minor + 1}`;
  const items: UpgradeItem[] = [];
  const open = issues.filter((i) => !i.silencedUntil);

  // 1. The next minor exists and is supported (an old cluster may be headed for a release already out of support).
  if (minor !== null) {
    const eol = KUBERNETES_EOL[minor + 1];
    const today = now.toISOString().slice(0, 10);
    items.push(
      !eol
        ? {
            id: 'release',
            status: 'unknown',
            title: t('upgrade.release.title', { next: next! }),
            detail: t('upgrade.release.unknown'),
          }
        : eol < today
          ? {
              id: 'release',
              status: 'warning',
              title: t('upgrade.release.bad', { next: next! }),
              detail: t('upgrade.release.old', { eol, after: `1.${minor + 2}` }),
            }
          : {
              id: 'release',
              status: 'ok',
              title: t('upgrade.release.title', { next: next! }),
              detail: t('upgrade.release.ok', { eol }),
            },
    );
  }

  // 1b. The operators the cluster runs support the next minor (their published matrices, insights/compat.ts).
  if (minor !== null) {
    const rows = componentCompat(detected, minor + 1);
    const label = (r: CompatRow) => `${r.name} ${r.version}${r.range ? ` (${r.range})` : ''}`;
    const no = rows.filter((r) => r.status === 'critical');
    const tested = rows.filter((r) => r.status === 'warning');
    const unknown = rows.filter((r) => r.status === 'unknown');
    if (rows.length > 0) {
      items.push(
        no.length > 0
          ? {
              id: 'components',
              status: 'critical',
              title: t('upgrade.components.bad', { next: next! }),
              detail: t('upgrade.components.no', { n: no.length }),
              names: top(no.map(label)),
            }
          : tested.length > 0 || unknown.length > 0
            ? {
                id: 'components',
                status: tested.length > 0 ? 'warning' : 'unknown',
                title: t('upgrade.components.title', { next: next! }),
                detail: t('upgrade.components.partly', { tested: tested.length, unknown: unknown.length }),
                names: top([...tested, ...unknown].map(label)),
              }
            : {
                id: 'components',
                status: 'ok',
                title: t('upgrade.components.title', { next: next! }),
                detail: t('upgrade.components.ok', { n: rows.length }),
                names: top(rows.map(label)),
              },
      );
    }
  }

  // 2. Deprecated APIs the next minor removes.
  const removed = open.filter((i) => i.id === `kubernetes-support/deprecated-apis/${next}`);
  items.push(
    removed.length > 0
      ? { id: 'apis', status: 'critical', title: t('upgrade.apis.bad'), detail: removed[0]!.cause }
      : prometheus
        ? { id: 'apis', status: 'ok', title: t('upgrade.apis.title'), detail: t('upgrade.apis.ok') }
        : { id: 'apis', status: 'unknown', title: t('upgrade.apis.unknownTitle'), detail: t('upgrade.apis.noProm') },
  );

  // 3. Nodes on the same version (one minor at a time; a straggler from the last upgrade first).
  const kubelets = inv.nodes.map((n) => ({ node: n.metadata.name, v: n.status?.nodeInfo?.kubeletVersion }));
  const behind = kubelets.filter((k) => minorOf(k.v) !== null && minorOf(k.v)! < (minor ?? 0));
  items.push(
    behind.length > 0
      ? {
          id: 'skew',
          status: 'warning',
          title: t('upgrade.skew.bad'),
          detail: t('upgrade.skew.behind', { n: behind.length }),
          names: top(behind.map((b) => `${b.node} (${b.v})`)),
        }
      : { id: 'skew', status: 'ok', title: t('upgrade.skew.title'), detail: t('upgrade.skew.ok') },
  );

  // 4. Disruption budgets that would block the drain.
  const pdbs = open.filter((i) => i.id.startsWith('pdb/'));
  items.push(
    pdbs.length > 0
      ? {
          id: 'pdb',
          status: 'critical',
          title: t('upgrade.pdb.bad'),
          detail: t('upgrade.pdb.blocking', { n: pdbs.length }),
          names: top(pdbs.map((i) => i.id.slice(4))),
        }
      : { id: 'pdb', status: 'ok', title: t('upgrade.pdb.title'), detail: t('upgrade.pdb.ok') },
  );

  // 5. Data only on one node: a drain cannot move it, the node's upgrade waits or the data is offline.
  const local = risks.flatMap((r) =>
    r.localData.filter((d) => !d.replicated).map((d) => `${d.namespace}/${d.pvc} (${r.node})`),
  );
  items.push(
    local.length > 0
      ? {
          id: 'local',
          status: 'warning',
          title: t('upgrade.local.bad'),
          detail: t('upgrade.local.found', { n: local.length }),
          names: top(local),
        }
      : { id: 'local', status: 'ok', title: t('upgrade.local.title'), detail: t('upgrade.local.ok') },
  );

  // 6. Workloads with every replica on one node: short outages while that node drains.
  const single = risks.flatMap((r) => r.singlePoints.map((s) => `${s.namespace}/${s.name}`));
  items.push(
    single.length > 0
      ? {
          id: 'single',
          status: 'warning',
          title: t('upgrade.single.bad'),
          detail: t('upgrade.single.found', { n: new Set(single).size }),
          names: top(single),
        }
      : { id: 'single', status: 'ok', title: t('upgrade.single.title'), detail: t('upgrade.single.ok') },
  );

  // 7. Room to drain: every node's pods fit on the others.
  const tight = risks.filter((r) => !r.capacity.fits);
  items.push(
    tight.length > 0
      ? {
          id: 'capacity',
          status: 'critical',
          title: t('upgrade.capacity.bad'),
          detail: t('upgrade.capacity.tight'),
          names: top(tight.map((r) => r.node)),
        }
      : { id: 'capacity', status: 'ok', title: t('upgrade.capacity.title'), detail: t('upgrade.capacity.ok') },
  );

  // 7b. Replicated storage healthy (its backups count under 9), with room for the replicas of a draining node (Longhorn, Rook-Ceph).
  const storage = open.filter((i) => /^(longhorn|rook-ceph|ceph)\/(?!backup\/)/.test(i.id));
  items.push(
    storage.length > 0
      ? {
          id: 'storage',
          status: storage.some((i) => i.severity === 'critical') ? 'critical' : 'warning',
          title: t('upgrade.storage.bad'),
          detail: t('upgrade.storage.found', { n: storage.length }),
          names: top(storage.map((i) => i.id)),
        }
      : { id: 'storage', status: 'ok', title: t('upgrade.storage.title'), detail: t('upgrade.storage.ok') },
  );

  // 8. etcd healthy, with a fresh snapshot to go back to.
  // Snapshots on the nodes alone are enough for that: the way back from an upgrade needs no copy outside.
  const etcd = open.filter((i) => i.id.startsWith('etcd/') && i.id !== 'etcd/snapshot-local');
  items.push(
    etcd.length > 0
      ? {
          id: 'etcd',
          status: 'critical',
          title: t('upgrade.etcd.bad'),
          detail: etcd[0]!.title,
          names: top(etcd.map((i) => i.id)),
        }
      : { id: 'etcd', status: 'ok', title: t('upgrade.etcd.title'), detail: t('upgrade.etcd.ok') },
  );

  // 9. Backups fresh.
  const backups = open.filter((i) => /\/backup|velero\/|snapshot-age|snapshot-failed/.test(i.id));
  items.push(
    backups.length > 0
      ? {
          id: 'backups',
          status: 'warning',
          title: t('upgrade.backups.bad'),
          detail: t('upgrade.backups.old', { n: backups.length }),
          names: top(backups.map((i) => i.id)),
        }
      : { id: 'backups', status: 'ok', title: t('upgrade.backups.title'), detail: t('upgrade.backups.ok') },
  );

  // 10. Nothing critical open right now: do not upgrade a cluster that is already broken.
  const critical = open.filter((i) => i.severity === 'critical');
  items.push(
    critical.length > 0
      ? {
          id: 'calm',
          status: 'critical',
          title: t('upgrade.calm.bad'),
          detail: t('upgrade.calm.broken', { n: critical.length }),
          names: top(critical.map((i) => i.id)),
        }
      : { id: 'calm', status: 'ok', title: t('upgrade.calm.title'), detail: t('upgrade.calm.ok') },
  );

  const verdict = items.some((i) => i.status === 'critical')
    ? 'critical'
    : items.some((i) => i.status === 'warning')
      ? 'warning'
      : 'ok';
  return { current: minor === null ? null : `1.${minor}`, next, distribution: distribution(inv), verdict, items };
}
