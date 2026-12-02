import type { ArgoApplication } from '../checks/argocd.check';
import { podOwner } from '../checks/pods.check';
import type { IssueChange } from '../checks/types';
import { allWorkloads, imagesOf } from '../discovery/discovery';
import type { Inventory } from '../inventory/inventory';
import type { IssueView } from '../status/snapshot';
import { argoStates, revisionOf } from '../views/workloads';

/** A change counts as the likely trigger when the issue began within this long after it. */
export const CHANGE_WINDOW_MS = 60 * 60_000;

const WORKLOAD_ISSUE = /^(?:pods|workloads)\/([^/]+)\/(Deployment|StatefulSet|DaemonSet)\/(.+)$/;
const ARGO_ISSUE = /^argocd\/([^/]+)\/([^/]+)\/(?:health|operation|sync|comparison|operation-stuck)$/;

/** The workload an issue is about, from its id or its log context. */
export function workloadOfIssue(issue: IssueView): { namespace: string; kind: string; name: string } | null {
  const m = WORKLOAD_ISSUE.exec(issue.id);
  if (m) {
    return { namespace: m[1]!, kind: m[2]!, name: m[3]! };
  }
  if (issue.logs?.workload) {
    return { namespace: issue.logs.namespace, ...issue.logs.workload };
  }
  return null;
}

function tagOf(image: string | undefined): string | undefined {
  if (!image) {
    return undefined;
  }
  const at = image.indexOf('@');
  const ref = at >= 0 ? image.slice(0, at) : image;
  const colon = ref.lastIndexOf(':');
  return colon > ref.lastIndexOf('/') ? ref.slice(colon + 1) : undefined;
}

/**
 * What changed shortly before an issue began: the Argo CD sync of the app
 * that manages its workload, or the rollout of the workload's newest
 * revision (both from data the run has, no extra read). The newest change
 * within CHANGE_WINDOW_MS before the issue's start wins; a sync and the
 * rollout it caused (within 5 minutes) are one change, named as the sync.
 * `rollback` names the app, so the app can offer to roll it back where that
 * action is on.
 */
export function annotateChanges(issues: IssueView[], inv: Inventory, apps: ArgoApplication[]): IssueView[] {
  const argo = argoStates(apps);
  const byApp = new Map(apps.map((a) => [`${a.metadata.namespace ?? 'argocd'}/${a.metadata.name}`, a]));
  const workloads = new Map(
    allWorkloads(inv).map(({ kind, w }) => [
      `${w.metadata.namespace ?? 'default'}/${kind}/${w.metadata.name}`,
      { kind, w },
    ]),
  );
  return issues.map((issue) => {
    const began = Date.parse(issue.since);
    if (!Number.isFinite(began) || issue.severity === 'info') {
      return issue;
    }
    const candidates: IssueChange[] = [];
    const appIssue = ARGO_ISSUE.exec(issue.id);
    if (appIssue) {
      const app = byApp.get(`${appIssue[1]}/${appIssue[2]}`);
      const at = app?.status?.operationState?.finishedAt ?? app?.status?.history?.at(-1)?.deployedAt;
      if (app && at) {
        const revision = app.status?.sync?.revision ?? app.status?.history?.at(-1)?.revision;
        candidates.push({
          kind: 'sync',
          at,
          app: app.metadata.name,
          ...(revision ? { revision: /^[0-9a-f]{40}$/.test(revision) ? revision.slice(0, 7) : revision } : {}),
          rollback: { namespace: app.metadata.namespace ?? 'argocd', app: app.metadata.name },
        });
      }
    }
    const target = workloadOfIssue(issue);
    if (target) {
      const key = `${target.namespace}/${target.kind}/${target.name}`;
      const found = workloads.get(key);
      if (found) {
        const pods = inv.pods.filter((p) => {
          const o = podOwner(p);
          return p.metadata.namespace === target.namespace && o.kind === target.kind && o.name === target.name;
        });
        const rev = revisionOf(found.kind, found.w, pods);
        const image = tagOf(imagesOf(found.w)[0]);
        const state = argo.get(key);
        if (state?.lastSyncAt) {
          candidates.push({
            kind: 'sync',
            at: state.lastSyncAt,
            app: state.app,
            ...(state.revision ? { revision: state.revision } : {}),
            ...(image ? { image } : {}),
            workload: target,
            rollback: { namespace: state.namespace, app: state.app },
          });
        }
        if (rev?.since) {
          candidates.push({
            kind: 'rollout',
            at: rev.since,
            ...(rev.number ? { revision: rev.number } : {}),
            ...(image ? { image } : {}),
            workload: target,
          });
        }
      }
    }
    const inWindow = candidates
      .filter((c) => {
        const at = Date.parse(c.at);
        return Number.isFinite(at) && at <= began && began - at <= CHANGE_WINDOW_MS;
      })
      .sort((a, b) => b.at.localeCompare(a.at));
    if (inWindow.length === 0) {
      return issue;
    }
    // A rollout within 5 minutes after a sync is that sync's doing: name the sync.
    const newest = inWindow[0]!;
    const sync = inWindow.find((c) => c.kind === 'sync');
    const change =
      newest.kind === 'rollout' && sync && Date.parse(newest.at) - Date.parse(sync.at) <= 5 * 60_000 ? sync : newest;
    return {
      ...issue,
      change: { ...change, minutesBefore: Math.max(0, Math.round((began - Date.parse(change.at)) / 60_000)) },
    };
  });
}
