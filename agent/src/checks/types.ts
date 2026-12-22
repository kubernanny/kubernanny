import { t, Text } from '../i18n/text';

export type Severity = 'warning' | 'critical';

/**
 * `info`: worth seeing, not a problem. Shown under "Hinweise", but never
 * colours the light, never costs score and never notifies.
 */
export type IssueSeverity = Severity | 'info';

/** What a check reports as a whole. `skipped`: the component is not installed in this cluster. */
export type CheckStatus = 'ok' | Severity | 'skipped' | 'error';

export type CheckId = 'nodes' | 'etcd' | 'pods' | 'longhorn' | 'certificates' | 'argocd' | 'cnpg' | 'alertmanager';

export type WorkloadKind = 'Deployment' | 'StatefulSet' | 'DaemonSet';

/**
 * An action an issue offers. The app never sends one of these back: it names
 * the issue and the action type, and the agent runs the action stored on the
 * issue it currently sees. So the app can only ever do what an open issue offers.
 */
export type IssueAction =
  /** `offer`: what this sync may do beyond a plain one (sync options), from the Application as this run read it. */
  | { type: 'argocd-sync'; namespace: string; app: string; offer?: SyncOffer }
  | { type: 'argocd-refresh'; namespace: string; app: string }
  /**
   * `secondary`: offered after the logs, with a hint that it only helps once the
   * cause is gone (a crash loop). `changed`: a ConfigMap the pod reads through
   * env/envFrom changed after its last start, so the restart is the fix.
   */
  | {
      type: 'restart';
      kind: WorkloadKind;
      namespace: string;
      name: string;
      secondary?: boolean;
      changed?: { kind: 'ConfigMap'; name: string };
    }
  | { type: 'logs'; namespace: string; pod: string; container?: string; previous?: boolean }
  | { type: 'cnpg-backup'; namespace: string; cluster: string }
  | { type: 'uncordon'; node: string }
  /** `from: 'CronJob'`: a new Job from the CronJob's jobTemplate. `from: 'Job'`: a copy of a failed stand-alone Job. */
  | { type: 'job-rerun'; namespace: string; from: 'CronJob' | 'Job'; name: string }
  /** The failed Job the issue names (a CronJob's last run, or a Job without owner); `uid` so a newer Job of the same name is never hit. */
  | { type: 'job-delete'; namespace: string; job: string; uid: string }
  | { type: 'reconcile-now'; kind: ReconcileKind; namespace: string; name: string }
  /** `uids`: of `pods`, in the same order, so a new pod under an old name is never hit. */
  | { type: 'cleanup-pods'; namespace: string; pods: string[]; uids?: string[] }
  | {
      type: 'force-delete-terminating';
      namespace: string;
      pod: string;
      uid?: string;
      node: string;
      statefulSet?: string;
    }
  | { type: 'longhorn-backup'; namespace: string; volume: string; label: string }
  | { type: 'velero-backup'; namespace: string; schedule: string }
  | { type: 'argocd-terminate-op'; namespace: string; app: string }
  /**
   * Delete the StatefulSet without its pods (`--cascade=orphan`) and sync the
   * Argo CD app that manages it, which creates it anew from Git: for a change
   * Kubernetes refuses on an existing StatefulSet (volumeClaimTemplates, selector).
   */
  | { type: 'statefulset-recreate'; namespace: string; name: string; app: { namespace: string; name: string } }
  /** `from` and `to` are quantities ("8Gi" -> "10Gi"); `template`: the StatefulSet whose volumeClaimTemplates made the claim. */
  | { type: 'pvc-expand'; namespace: string; name: string; from: string; to: string; template?: string };

/** A resource of an Argo CD app: kind, name and, for namespaced ones, namespace. */
export interface SyncResource {
  kind: string;
  name: string;
  namespace?: string;
}

/**
 * Why the last sync failed, when Kubernetes refused the change itself:
 * `duplicate` a list entry would be there twice ("Duplicate value", e.g. a
 * port renamed under the same name), `immutable` a field that cannot change
 * after creation, `invalid` any other refused object ("is invalid").
 */
export type SyncFailureKind = 'duplicate' | 'immutable' | 'invalid';

/**
 * The options a sync of one app can be run with (docs/CHECKS.md, "Sync
 * options"), from the Application itself. The app chooses among them; the
 * agent checks the choice against this offer and against the Application as
 * it is when the sync starts.
 */
export interface SyncOffer {
  /** In the cluster, no longer in Git (`status.resources[].requiresPruning`): what a sync with prune deletes. At most SYNC_PRUNE_LIMIT. */
  prune: SyncResource[];
  /** More resources require pruning than listed: prune is not offered then, the list would not say everything it deletes. */
  pruneMore?: boolean;
  /** Server-Side Apply is in effect already: the app's own sync options or the last sync's name it. */
  serverSide: boolean;
  /** The last sync failed because Kubernetes refused a change; `message` is Argo CD's, cut to 600 characters. */
  failure?: { kind: SyncFailureKind; message: string };
  /** Prune can be chosen: resources require pruning and `argocd-sync-prune` is on. */
  canPrune: boolean;
  /** Replace can be chosen: the last sync failed with a refused patch that a replace can fix, and `argocd-sync-replace` is on. */
  canReplace: boolean;
}

/** The options the app may send with `argocd-sync` (body of `POST /api/actions/argocd-sync`). */
export interface SyncOptions {
  /** Delete what is no longer in Git: exactly the resources the person confirmed, as `Kind/namespace/name`. */
  prune?: string[];
  serverSideApply?: boolean;
  replace?: boolean;
}

/** The objects `reconcile-now` can ask their controller to reconcile at once. */
export type ReconcileKind =
  'Kustomization' | 'HelmRelease' | 'ExternalSecret' | 'InfisicalStaticSecret' | 'Certificate';

export type IssueActionType = IssueAction['type'];

/**
 * Every action type with a switch: the ones issues offer, plus actions that
 * stand on their own (`argocd-rollback`, offered on the Argo CD sheet for any
 * manual-sync app, whether or not something is wrong with it), plus
 * `config-change-hint`: no button, but the read behind the crash loop's
 * restart offer (whether a ConfigMap of the environment changed after the
 * start), which needs `get` on ConfigMaps cluster-wide and is opt-in, plus
 * the two sync options that write more than a plain sync (`argocd-sync-prune`
 * deletes what is no longer in Git, `argocd-sync-replace` replaces objects
 * instead of patching them): no button of their own, a choice in the sync's
 * confirmation.
 */
export type ActionType =
  IssueActionType | 'argocd-rollback' | 'config-change-hint' | 'argocd-sync-prune' | 'argocd-sync-replace';

/**
 * Action types that stay locked until the deployment opts in (Helm
 * `actions.enabled`, env `ENABLED_ACTIONS`). The app cannot switch them on.
 * Each needs a permission whose misuse by a compromised pod reaches further
 * than the action itself (create Jobs, force-delete pods, end an Argo CD
 * operation, grow volumes, delete or replace what an Argo CD app manages),
 * see docs/SECURITY.md.
 */
export const OPT_IN_ACTIONS: readonly ActionType[] = [
  'argocd-rollback',
  'job-rerun',
  'force-delete-terminating',
  'argocd-terminate-op',
  'pvc-expand',
  'statefulset-recreate',
  'config-change-hint',
  'argocd-sync-prune',
  'argocd-sync-replace',
];

export interface Issue {
  /** Stable across runs, so the app and the notifier can follow one problem. */
  id: string;
  /** The area it belongs to (a check id or a module id). */
  check: CheckId | string;
  severity: IssueSeverity;
  /** What is broken, short: "Node rke2-node-4 NotReady". */
  title: Text;
  /** Why, in one or two sentences. */
  cause: Text;
  actions: IssueAction[];
  /**
   * Actions that would fit this issue but are switched off, so the app can
   * say what else is possible and how to switch it on. Only the type, why it
   * is off, and the action's name and description: no target. Absent when
   * nothing is off (and from agents before this field).
   */
  unavailable?: UnavailableAction[];
  /** OSV advisory ids (vulnerabilities module); the app links each to osv.dev. */
  advisories?: string[];
  /**
   * How this issue comes about (source, thresholds, window), for the app's
   * "i". Set by the run from `explain/explain.ts` unless the module set a
   * more specific one; `docs` is the section on kubernanny.app/docs.
   */
  explain?: Text;
  docs?: string;
  /** Measured facts that back the issue up ("502: 70", "p95 2.4 s"), shown under the cause. */
  facts?: IssueFact[];
  /**
   * Whose logs belong to this issue: pods the agent took from its own
   * inventory (never from the request or an in-cluster answer), so the app
   * can show their logs around the time of the problem (GET /logs/context).
   */
  logs?: LogContext;
  /** A link into Grafana Explore with the issue's pods and time range (Loki), when Grafana's URL is known. */
  explore?: string;
  /** What changed shortly before the issue began (insights/changes.ts): the likely trigger. */
  change?: IssueChange;
}

export interface IssueChange {
  kind: 'sync' | 'rollout';
  /** When the change happened (sync finished, oldest pod of the new revision started). */
  at: string;
  /** Minutes between the change and the issue's start. */
  minutesBefore?: number;
  /** The Argo CD app that synced. */
  app?: string;
  /** The synced revision (short commit) or the Deployment's revision number. */
  revision?: string;
  /** The image tag the workload runs now. */
  image?: string;
  workload?: { namespace: string; kind: string; name: string };
  /** The app to roll back, where `argocd-rollback` is on and the app qualifies (the app checks). */
  rollback?: { namespace: string; app: string };
}

export interface IssueFact {
  label: Text;
  value: string | Text;
  tone?: 'ok' | 'warning' | 'critical' | 'muted';
}

export interface LogContext {
  namespace: string;
  /** The workload the pods belong to, for the title and for Loki's label selection. */
  workload?: { kind: string; name: string };
  pods: string[];
  /** ISO start of the interesting window (the problem's window, or a little before). */
  from: string;
}

/**
 * Why an action is not available: switched off in the app (`off`, the app can
 * switch it on), or locked in the deployment (`locked`): an opt-in type not
 * named in Helm `actions.enabled` (`opt-in`), or named in `actions.disabled`
 * (also every write action with `rbac.allowActions: false`) (`disabled`).
 */
export type ActionLock = { state: 'off' } | { state: 'locked'; lockedBy: 'opt-in' | 'disabled' };

export type UnavailableAction = { type: IssueActionType; label: Text; description: Text } & ActionLock;

export interface CheckContext {
  now: Date;
}

export interface Check {
  id: CheckId;
  label: Text;
  /** Resolves to null when the component is not installed (CRD or service missing). */
  run(ctx: CheckContext): Promise<Issue[] | null>;
}

/** The worst severity; `info` counts as fine. */
export function worst(severities: Iterable<IssueSeverity>): 'ok' | Severity {
  let result: 'ok' | Severity = 'ok';
  for (const s of severities) {
    if (s === 'critical') {
      return 'critical';
    }
    if (s === 'warning') {
      result = 'warning';
    }
  }
  return result;
}

export interface Condition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
  lastTransitionTime?: string;
}

export function condition(conditions: Condition[] | undefined, type: string): Condition | undefined {
  return conditions?.find((c) => c.type === type);
}

export interface ObjectMeta {
  name: string;
  namespace?: string;
  /** Kept by the inventory (strip.ts); job-delete deletes only the Job with this uid. */
  uid?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  creationTimestamp?: string;
  ownerReferences?: { kind: string; name: string; apiVersion?: string; uid?: string }[];
}

/** A duration as people say it: minutes, then hours, from two days on days. */
export function ageText(ms: number): Text {
  const hours = ms / 3_600_000;
  if (hours < 1) {
    return t('age.minutes', { n: Math.max(1, Math.round(ms / 60_000)) });
  }
  if (hours < 48) {
    return t('age.hours', { n: Math.round(hours) });
  }
  return t('age.days', { n: Math.round(hours / 24) });
}
