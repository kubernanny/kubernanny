import { NodeRisk, Tone, UpgradeCheck } from '../../core/agent.model';
import { bytes } from '../../core/format';
import { Translator } from '../../i18n/translator';

export interface RiskCard {
  node: string;
  tone: Tone;
  verdict: string;
  summary: string;
  parts: { title: string; lines: { text: string; tone: Tone }[] }[];
}

/** What losing each node would do, as cards: worst first, each with what stops, what data goes offline, etcd and room. */
export function riskCards(nodes: NodeRisk[], tr: Translator): RiskCard[] {
  const rank = { critical: 0, warning: 1, ok: 2 } as const;
  return [...nodes]
    .sort((a, b) => rank[a.verdict] - rank[b.verdict] || a.node.localeCompare(b.node))
    .map((n) => {
      const parts: RiskCard['parts'] = [];
      if (n.singlePoints.length > 0) {
        parts.push({
          title: tr.t('resilience.singlePoints', { count: n.singlePoints.length }),
          lines: n.singlePoints.map((s) => ({
            text: `${s.namespace}/${s.name}`,
            tone: 'warning' as Tone,
          })),
        });
      }
      if (n.localData.length > 0) {
        parts.push({
          title: tr.t('resilience.localData', { count: n.localData.length }),
          lines: n.localData.map((d) => ({
            text: tr.t(d.replicated ? 'resilience.localReplicated' : 'resilience.localOnly', {
              pvc: `${d.namespace}/${d.pvc}`,
              owner: d.owner,
            }),
            tone: (d.replicated ? 'muted' : 'critical') as Tone,
          })),
        });
      }
      const other: RiskCard['parts'][number]['lines'] = [];
      if (n.etcd) {
        other.push({
          text: tr.t(n.etcd.quorum ? 'resilience.etcdOk' : 'resilience.etcdLost', {
            after: n.etcd.after,
            members: n.etcd.members,
          }),
          tone: n.etcd.quorum ? 'ok' : 'critical',
        });
      }
      other.push({
        text: tr.t(n.capacity.fits ? 'resilience.roomOk' : 'resilience.roomShort', {
          move: bytes(n.capacity.memMove, tr.lang),
          free: bytes(n.capacity.memFree, tr.lang),
        }),
        tone: n.capacity.fits ? 'ok' : 'critical',
      });
      parts.push({ title: tr.t('resilience.cluster'), lines: other });
      const losses = n.localData.filter((d) => !d.replicated).length;
      return {
        node: n.node,
        tone: n.verdict,
        verdict: tr.t(
          n.verdict === 'ok'
            ? 'resilience.verdictOk'
            : n.verdict === 'warning'
              ? 'resilience.verdictWarning'
              : 'resilience.verdictCritical',
        ),
        summary:
          n.verdict === 'ok'
            ? tr.t('resilience.summaryOk')
            : [
                n.singlePoints.length > 0
                  ? tr.n('resilience.summarySingle', n.singlePoints.length)
                  : null,
                losses > 0 ? tr.n('resilience.summaryData', losses) : null,
                n.etcd && !n.etcd.quorum ? tr.t('resilience.summaryEtcd') : null,
                !n.capacity.fits ? tr.t('resilience.summaryRoom') : null,
              ]
                .filter(Boolean)
                .join(', '),
        parts,
      };
    });
}

export interface UpgradeView {
  title: string;
  tone: Tone;
  verdict: string;
  items: { icon: string; tone: Tone; title: string; detail: string; names: string[] }[];
}

const ICON: Record<string, string> = {
  ok: 'checkmark-circle',
  warning: 'warning',
  critical: 'alert-circle',
  unknown: 'help-circle-outline',
};

export function upgradeView(u: UpgradeCheck, tr: Translator): UpgradeView {
  return {
    title: u.next ? tr.t('upgradeCheck.title', { next: u.next }) : tr.t('upgradeCheck.titlePlain'),
    tone: u.verdict,
    verdict: tr.t(
      u.verdict === 'ok'
        ? 'upgradeCheck.ready'
        : u.verdict === 'warning'
          ? 'upgradeCheck.mostly'
          : 'upgradeCheck.notYet',
    ),
    // What needs doing first, then what is fine.
    items: [...u.items]
      .sort((a, b) => Number(a.status === 'ok') - Number(b.status === 'ok'))
      .map((i) => ({
        icon: ICON[i.status] ?? 'help-circle-outline',
        tone: (i.status === 'unknown' ? 'muted' : i.status) as Tone,
        title: i.title,
        detail: i.detail,
        names: i.names ?? [],
      })),
  };
}
