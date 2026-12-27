# Insights: what changed, what if a node fails, ready to upgrade?

Kubernanny's insights answer the questions you ask before and after a problem in a self-hosted Kubernetes cluster: what changed right before it broke (and how to roll it back), what happens if a node fails, whether the cluster is ready for the next Kubernetes upgrade, which requests and limits are wrong, and what to write in the incident report. They are worked out from what the agent already reads, change nothing in the cluster and raise no issues of their own.

| Insight                                                       | Where in the app            | Needs                                       |
| ------------------------------------------------------------- | --------------------------- | ------------------------------------------- |
| [What changed before an issue](#what-changed-before-an-issue) | on the issue                | Argo CD (optional)                          |
| [If a node fails](#if-a-node-fails)                           | Nodes tab                   | nothing extra                               |
| [Upgrade check](#upgrade-check)                               | Nodes tab                   | nothing extra; Prometheus for the API check |
| [Rightsizing](#rightsizing-requests-and-limits)               | workload card, "Resources"  | Prometheus with cAdvisor metrics            |
| [Incident report](#incident-report)                           | "Last 7 days", share button | nothing extra                               |

## What changed before an issue

<p><img src="screenshots/100-change-before-issue.png" alt="An OOMKilled issue with a box: began 12 min after a rollout, image 2026-06-02-0" width="260"></p>

Most outages start with a change. When an issue about a workload began within **60 minutes after** a change to it, the issue says so in a box above its cause:

- **an Argo CD sync** of the app that lists the workload in its resources: when, which revision, and the new image tag;
- **a rollout** of the Deployment without Argo CD (a new ReplicaSet, e.g. from `helm upgrade` or `kubectl set image`): when, the revision and the image.

A sync and the rollout it caused within five minutes are one change, named as the sync. With several changes in the window, the newest one before the issue counts. The rule is deliberately simple: "began 12 minutes after a sync" is a strong hint, not proof; a crash that started after a node reboot an hour after the last deploy has no box.

**Rolling back**: when the app is a manual-sync, single-source Argo CD app and the opt-in `argocd-rollback` action is on (Helm `actions.enabled: [argocd-rollback]`), the box has a **Roll back** button that opens the Argo CD sheet with the app's history ([CHECKS.md](CHECKS.md#argo-cd-argocd)). Kubernanny never rolls back by itself.

In the API every issue may carry `change: { kind: sync|rollout, at, minutesBefore, app?, revision?, image?, workload?, rollback?: { namespace, app } }` ([API.md](API.md#insights)).

## If a node fails

<p><img src="screenshots/101-node-loss.png" alt="If a node fails: rke2-node-4 would take 9 workloads down briefly and one database volume offline" width="260"></p>

A what-if per node, from what runs right now: "if this node went away now, what would happen?" Nothing is drained or changed. For each node:

- **Briefly down until rescheduled**: workloads whose every ready pod runs on this node (one replica, or all replicas on the same node). They are down until Kubernetes starts them elsewhere, usually a few minutes; DaemonSets are left out.
- **Data only on this node**: volumes on node-local storage (`local-path`, OpenEBS LocalPV, TopoLVM, `no-provisioner`) used by pods here. If the same owner has a ready pod on another node (a CloudNativePG replica), the data is still served; otherwise it is **offline until the node is back**, and the pod cannot start elsewhere.
- **etcd**: how many members stay, and whether the quorum holds (only where the agent sees etcd pods; k3s with SQLite and managed control planes have none).
- **Room**: the memory and CPU requested by the pods that would move, against what the other ready, schedulable nodes have free.

Verdict: **outage** when data goes offline, etcd loses its quorum or the other nodes cannot take the pods; **short outages** when workloads are briefly down, node-local data has a replica, or room gets tight (over 80 %); otherwise **survives**. Nodes are sorted worst first.

Typical fixes: a second replica with a `topologySpreadConstraint` or pod anti-affinity, a replicated database (CNPG `instances: 2`), replicated storage (Longhorn, Ceph) for data that must survive a node, one more node when room is short.

## Upgrade check

<p><img src="screenshots/102-upgrade-check.png" alt="Ready for Kubernetes 1.34? Not yet: components that do not support it, a disruption budget that blocks the drain, overdue backups" width="260"></p>

"Am I ready for the next Kubernetes minor?" as a checklist, from the current version to the next one (`1.33` → `1.34`). Upgrades with RKE2, k3s (system-upgrade-controller) and kubeadm drain one node after another, so most items are about what a drain does. Each item's title says how it came out: "Backups current" when they are, "Backups overdue" when not.

| Item                                    | Checks                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kubernetes 1.x is released              | the next minor exists and until when it is supported; if it is already out of support, a warning to plan the step after it right away                                                                                                                                                                                              |
| Components support 1.x                  | the operators the cluster runs against their published support tables, per installed version: CloudNativePG (supported, or only tested), Argo CD (tested versions), cert-manager (supported range), Longhorn (minimum only, so above it the item stays "check yourself"). A version a table does not list is "unknown", never "ok" |
| No removed APIs in use                  | the [deprecated-API check](CHECKS.md#kubernetes-version-kubernetes-support) for the next minor, from Prometheus' `apiserver_requested_deprecated_apis`; without Prometheus "not checkable"                                                                                                                                         |
| Every node on the same version          | kubelet version skew between nodes: Kubernetes goes one minor at a time                                                                                                                                                                                                                                                            |
| No disruption budget blocks the drain   | PodDisruptionBudgets that allow no disruption: the drain waits until it gives up                                                                                                                                                                                                                                                   |
| No data on one node only                | node-local volumes without a replica ([If a node fails](#if-a-node-fails))                                                                                                                                                                                                                                                         |
| Workloads survive a drain               | workloads with all pods on one node                                                                                                                                                                                                                                                                                                |
| Room to move                            | each node's pods fit on the others                                                                                                                                                                                                                                                                                                 |
| Storage healthy, with room for replicas | no open Longhorn or Rook-Ceph problem (degraded volumes, too little free space): a drain moves replicas                                                                                                                                                                                                                            |
| etcd healthy                            | no open [etcd issue](CHECKS.md#etcd-etcd)                                                                                                                                                                                                                                                                                          |
| Backups current                         | no overdue or failed backup (CNPG, Longhorn, Velero, etcd snapshots)                                                                                                                                                                                                                                                               |
| No critical problems open               | fix first, then upgrade                                                                                                                                                                                                                                                                                                            |

Verdict: **ready**, **mostly** (warnings) or **not yet** (anything critical). The list shows what needs doing first.

**Where the version data comes from.** The Kubernetes end-of-life dates (endoflife.date, which follows kubernetes.io/releases), those of the Linux distributions for the [operating system check](CHECKS.md#operating-system-of-the-nodes-os-support) (also endoflife.date) and the support tables of CloudNativePG, Argo CD, cert-manager and Longhorn are fetched from each project's own published source by `agent/scripts/update-upstream.mjs` whenever the agent image is built (every release and every `edge` build), and baked into the image. Nobody maintains version lists by hand. If a source is unreachable during the build, the copy in `agent/src/data/upstream.generated.ts` is used; `npm run upstream:update` refreshes that copy. The agent itself fetches nothing at runtime.

Not covered, because the agent cannot see it without more permissions: the `kubeVersion` constraints of your Helm charts (they live in Helm's release secrets). In a GitOps repository, `helm template --kube-version` and [pluto](https://github.com/FairwindsOps/pluto) in CI check that before the upgrade.

## Rightsizing: requests and limits

<p><img src="screenshots/103-rightsizing.png" alt="Rightsizing on a workload card: memory limit 256Mi to 320Mi, peak at 94 % of the limit, with a Helm snippet to copy" width="260"></p>

On the workload card, under "Resources": seven days of real use against the pod's requests and limits, and what to change. Needs Prometheus with cAdvisor's container metrics (kube-prometheus-stack has them); without, the part is not shown.

- **Memory**: the highest working set of one pod in seven days (`max_over_time(container_memory_working_set_bytes[7d])`, its containers summed).
- **CPU**: the 95th percentile of one pod's CPU over seven days (`quantile_over_time(0.95, rate(container_cpu_usage_seconds_total[5m])[7d:15m])`).

Suggestions:

- **Memory limit within 10 % of the peak** (warning): raise it to the peak plus 30 %; the next spike is an OOMKill.
- **Memory request far above the peak** (less than half used, over 64 Mi to gain): lower it to the peak plus 20 %. No request at all: set one.
- **CPU request over three times the p95** (and 50 m to gain): lower it to the p95 plus 20 %. No request: set one.

Values are rounded up to 16 Mi and 10 m. For single-container workloads the card has a `resources:` block with the suggestions applied, to paste into the chart's values (**Copy Helm values**). Suggestions only: Kubernanny never changes a workload. A week that includes a rare peak (a monthly batch) can still be too short; look before you lower.

## Incident report

<p><img src="screenshots/104-incident-share.png" alt="The last seven days with a share button on every incident" width="260"></p>

Every incident in "Last 7 days" has a share button. It writes a plain-text report in the app's language and opens the phone's share sheet (or copies it on the web), ready for a chat, a ticket or a post-mortem:

```
Incident: default/shop-mcp-chart: OOMKilled (2 pods)
Severity: critical
12/02, 20:20 to 20:44 (24 min)
Before: began 12 min after a rollout, image 2026-06-02-0
Cause: The container shop needs more memory than its limit of 256Mi and is killed (OOMKilled, 9 restarts). A restart does not help: raise the memory limit.
Actions:
- 20:31 Restarted default/shop-mcp-chart (Pixel 9)

Created with Kubernanny, 12/02, 20:45
```

It holds the episode (start, end or "still open", duration, flapping count), the cause and measured facts while the issue is open or as last seen, the change before it, the actions run from Kubernanny during the episode with the device that ran them, and whether it was silenced. The agent keeps the last 500 actions in memory, so after a restart the report has none from before it.

## Privacy

Insights are computed inside the agent from the inventory and, for the API and rightsizing checks, from your own Prometheus. Nothing is sent anywhere; the report leaves the phone only when you share it.
