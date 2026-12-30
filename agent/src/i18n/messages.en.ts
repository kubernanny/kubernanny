/**
 * English texts. Same keys and parameters as the German catalog (`satisfies
 * Messages`: a missing or extra key, or a parameter of another type, does not
 * compile). Written as English, not translated word for word. No em or en dashes.
 */
import { componentsEn } from './components.en';
import type { Messages } from './messages.de';
import { standardAlertsEn } from './standard-alerts.en';

const n1 = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const workloads = (n: number) => n1(n, 'workload', 'workloads');

export const en = {
  raw: (p) => p.text,
  'common.sentences': (p) => p.parts.join(' '),
  'common.ago': (p) => `${p.age} ago`,
  'common.ofTotal': (p) => `${p.part} of ${p.total}`,
  'common.number': (p) => p.n.toLocaleString('en-US'),
  'module.moreIssues.title': (p) => `${p.n} more reports`,
  'module.moreIssues.cause': 'This module reports more than the app shows. The full list is in the tool itself.',
  'common.yes': 'yes',

  'age.minutes': (p) => `${p.n} min`,
  'age.hours': (p) => `${p.n} h`,
  'age.days': (p) => n1(p.n, 'day', 'days'),

  'stat.version': 'Version',
  'stat.ready': 'Ready',
  'stat.cpu': 'CPU',
  'stat.ram': 'Memory',
  'stat.backups': 'Backups',
  'stat.lastBackup': 'Last backup',
  'stat.database': 'Database',
  'stat.workloads': 'Workloads',

  'module.checkFailed': 'Check failed',
  'error.agentHandover': 'The agent is being updated. Try again in a moment.',
  'module.staleRead': (p) => `Could not read ${p.kinds}. Showing the last known state.`,
  'workloadHealth.scheduled': 'Runs on a schedule',
  'workloadHealth.none': 'No pods scheduled',
  'workloadHealth.ready': (p) => `${n1(p.n, 'pod', 'pods')} ready`,
  'workloadHealth.partial': (p) => `${p.ready} of ${p.total} pods ready`,

  'module.nodes.name': 'Nodes',
  'module.nodes.description': 'Reachability, pressure and load of the machines.',
  'nodes.notReady.title': (p) => `Node ${p.node} NotReady`,
  'nodes.notReady.cordoned': (p) =>
    `The node is cordoned, probably for a planned reboot (kured). ${p.message ?? ''}`.trim(),
  'nodes.notReady.silent': 'The kubelet has stopped reporting to the API server.',
  'nodes.pressure.title': (p) => `Node ${p.node}: ${p.type}`,
  'nodes.pressure.cause': (p) => `The kubelet reports ${p.type}.`,
  'nodes.cordoned.title': (p) => `Node ${p.node} cordoned for ${p.age}`,
  'nodes.cordoned.cause':
    'It is ready but takes no new pods. No kured reboot and no drain is running: probably forgotten after maintenance.',
  'nodes.memory.title': (p) => `Node ${p.node}: memory ${p.pct}% used`,
  'nodes.memory.cause': (p) => `${p.used} of ${p.total}. Beyond this the kubelet starts evicting pods.`,
  'nodes.disk.title': (p) => `Node ${p.node}: disk ${p.pct}% full`,
  'nodes.disk.cause': 'From 85% the kubelet removes images, from 90% it sets DiskPressure and evicts pods.',
  'nodes.stat.cores': 'Cores',
  'nodes.stat.memory': 'Memory',
  'nodes.summary.notReady': (p) => `${n1(p.n, 'node', 'nodes')} not ready`,
  'nodes.summary.ready': (p) => `${n1(p.n, 'node', 'nodes')} ready`,

  'module.etcd.name': 'etcd',
  'module.etcd.description': "The API server's data store. Without quorum the cluster stands still.",
  'etcd.noQuorum.title': (p) => `etcd has lost quorum (${p.ready}/${p.total})`,
  'etcd.noQuorum.cause': (p) =>
    `Only ${p.ready} of ${p.total} members are ready, ${p.quorum} are needed. The API server accepts no more changes. Affected: ${p.names}.`,
  'etcd.memberDown.title': (p) => `etcd member down (${p.ready}/${p.total})`,
  'etcd.memberDown.cause': (p) =>
    p.spare === 0
      ? `Not ready: ${p.names}. One more failure and quorum is lost.`
      : `Not ready: ${p.names}. ${n1(p.spare, 'more failure', 'more failures')} can be absorbed before quorum is lost.`,
  'etcd.stat.membersReady': 'Members ready',
  'etcd.stat.walFsync': 'WAL fsync p99',
  'etcd.stat.leaderChanges': 'Leader changes 1 h',
  'etcd.stat.lastSnapshot': 'Last snapshot',
  'etcd.summary.none': 'No etcd pods visible (external or kine)',
  'etcd.summary.ok': (p) => `${p.n} members, quorum holds`,
  'etcdSnapshots.none.title': 'No etcd snapshots',
  'etcdSnapshots.none.cause':
    'The cluster does not know a single etcd snapshot. Without one it cannot be restored after data loss (check etcd-snapshot-schedule-cron).',
  'etcdSnapshots.failed.title': 'Last etcd snapshot failed',
  'etcdSnapshots.failed.cause': (p) => `${p.node ?? ''} ${p.location}: ${p.message ?? 'error'}`.trim(),
  'etcdSnapshots.local': '(local)',
  'etcdSnapshots.onlyLocal.title': 'etcd snapshots exist only on the nodes',
  'etcdSnapshots.onlyLocal.cause':
    'No snapshot is in S3. If the nodes are lost, the snapshots go with them and the cluster cannot be restored. Set up etcd-s3 in the RKE2 or k3s configuration. Kubernanny cannot see copies you make elsewhere yourself.',
  'etcdSnapshots.onlyLocal.failedUpload': (p) =>
    `No usable snapshot is in S3, uploading fails: ${p.message ?? 'error'}. If the nodes are lost, the snapshots go with them.`,
  'etcdSnapshots.age.title': (p) => `Last valid etcd snapshot was ${p.age} ago`,
  'etcdSnapshots.noValid.title': 'No valid etcd snapshot',
  'etcdSnapshots.age.cause':
    'Without a fresh snapshot, losing etcd loses everything since the last one: every resource created or changed since then.',

  'module.apiserver.name': 'API server',
  'module.apiserver.description':
    'The certificate of the API server, scheduler and controller manager, APIs of other components and namespaces that hang while being deleted.',
  'apiserver.cert.expired': "The API server's certificate has expired",
  'apiserver.cert.expiring': (p) => `The API server's certificate expires in ${p.age}`,
  'apiserver.cert.cause':
    'After that nothing reaches the API server any more: kubectl, controllers, kubelets. RKE2 and k3s renew it on restart when it expires within 90 days (rke2 certificate rotate).',
  'apiserver.stat.controlPlane': 'Scheduler and controllers',
  'apiserver.stat.certValidUntil': 'Certificate valid until',
  'apiserver.summary.cert': (p) => `Certificate valid for another ${p.age}`,
  'apiserver.summary.reachable': 'Reachable',

  // ---------- control plane, addresses, silent failures ----------
  'pods.restarts.title': (p) => `${p.workload}: ${p.n} restarts in ${p.age}`,
  'pods.restarts.cause': (p) =>
    `Container ${p.container} runs for a while each time and then dies, last ${p.ago} ago (${p.reason}, code ${p.exitCode}).${p.reason === 'OOMKilled' ? ' It needs more memory than its limit allows, or leaks it.' : ' The log of the last run shows why.'}`,
  'workloads.notCreated': (p) => `Kubernetes may not create the pods: ${p.message}`,
  'workloads.notScheduled': (p) => `No node takes the pod: ${p.message}`,
  'workloads.podWaits': (p) => `${p.pod}: ${p.message}`,
  'workloads.nodeNotReady': (p) => `${p.pod} is on node ${p.node}, which is not ready.`,
  'workloads.initRuns': (p) =>
    `Init container ${p.container} has been running for ${p.age}; the real containers start only after it.`,
  'workloads.dns.title': 'The cluster DNS is not running',
  'workloads.dns.cause': (p) =>
    `There is not a single pod behind ${p.service}. No pod can resolve names any more, neither in the cluster nor on the internet. Check whether CoreDNS was scaled to 0 or deleted.`,
  'jobs.blocked.title': (p) => `CronJob ${p.cron}: a run has been hanging for ${p.age}`,
  'jobs.blocked.cause': (p) =>
    `${p.job} does not finish. With concurrencyPolicy: Forbid every later run is skipped meanwhile. activeDeadlineSeconds in the Job ends such a run by itself in future.`,
  'jobs.piling.title': (p) => `CronJob ${p.cron}: ${p.n} runs at the same time`,
  'jobs.piling.cause': (p) =>
    `The runs do not finish and pile up, the oldest (${p.job}) for ${p.age}. concurrencyPolicy: Forbid stops the pile, activeDeadlineSeconds ends runs that hang.`,
  'jobs.late.title': (p) => `CronJob ${p.cron} no longer starts`,
  'jobs.late.cause': (p) =>
    `The last run began ${p.age} ago; by its schedule (${p.schedule}) a new one should have started long since. Usually the kube-controller-manager is down, or the CronJob may not create Jobs (quota, webhook).`,
  'jobs.late.never': (p) =>
    `Created ${p.age} ago and never run, although its schedule (${p.schedule}) called for a run. Usually the kube-controller-manager is down, or the CronJob may not create Jobs (quota, webhook).`,
  'controlPlane.stopped.title': (p) => `${p.name} has been silent for ${p.age}`,
  'controlPlane.scheduler.cause':
    'New pods get no node and stay Pending, also the replacement of failed or evicted ones. What runs already keeps running. Check the kube-scheduler pod on the control plane nodes (on k3s the k3s service).',
  'controlPlane.controllerManager.cause':
    'The cluster no longer heals itself: failed pods are not replaced, rollouts and CronJobs stand still, and a node that fails goes unnoticed. Other checks may show outdated states meanwhile. Check the kube-controller-manager pod on the control plane nodes (on k3s the k3s service).',
  'apiserver.api.title': (p) => `API ${p.api} does not answer`,
  'apiserver.api.cause': (p) =>
    `Another component serves this API and cannot be reached. Meanwhile namespaces cannot be deleted and kubectl gets slow. If it was uninstalled, remove what is left: kubectl delete apiservice ${p.api}`,
  'namespaces.terminating.title': (p) => `Namespace ${p.namespace} has been deleting for ${p.age}`,
  'namespaces.terminating.cause': (p) =>
    `The deletion hangs. ${p.message ?? 'Kubernetes gives no reason.'} Usually the controller that has to remove a finalizer is gone, because it was uninstalled first.`,
  'module.routes.name': 'Addresses',
  'module.routes.description':
    'Whether every address (Ingress, HTTPRoute, IngressRoute) has something behind it, and how long its certificates are valid.',
  'routes.title': (p) => `${p.route} leads nowhere`,
  'routes.noService': (p) => `The Service ${p.service} the address forwards to does not exist. Visitors get an error.`,
  'routes.noPort': (p) => `The Service ${p.service} has no port ${p.port} (it has: ${p.ports}). Visitors get an error.`,
  'routes.noPods': (p) =>
    `The Service ${p.service} finds no pods: no workload in the namespace carries the labels of its selector (${p.selector}).`,
  'routes.certificate.expired': (p) =>
    `Expired ${p.age} ago, browsers warn about the site. The certificate is in Secret ${p.secret}.`,
  'routes.certificate.expiring': (p) =>
    `This is what the ingress controller serves; no renewal has arrived. The certificate is in Secret ${p.secret}.`,
  'routes.stat.routes': 'Addresses',
  'routes.stat.certificates': 'Certificates checked',
  'routes.summary.ok': (p) => `${n1(p.n, 'target', 'targets')} in place`,
  'routes.summary.problems': (p) => `${n1(p.n, 'problem', 'problems')} with addresses`,
  'volumes.pending.noClass': (p) =>
    `This cluster has no StorageClass ${p.storageClass}, so nothing creates the volume.`,
  'explain.routes':
    'Compares every Ingress, HTTPRoute and IngressRoute with the Services and pods: the Service or its port is missing, or no workload matches the selector. Workloads scaled to 0 on purpose do not count. For TLS hosts also the certificate the ingress controller serves inside the cluster; where that is not possible the host stays unchecked.',

  'module.pods.name': 'Workloads',
  'module.pods.description': 'Crashing containers, stuck rollouts, failed jobs.',
  'pods.title': (p) => `${p.workload}: ${p.reason}${p.pods > 1 ? ` (${p.pods} pods)` : ''}`,
  'pods.broken.cause': (p) =>
    [
      p.message,
      p.exitReason !== undefined ? `Last exit: ${p.exitReason} (code ${p.exitCode}).` : '',
      `${n1(p.restarts, 'restart', 'restarts')}.`,
    ]
      .filter(Boolean)
      .join(' '),
  'pods.oom.title': (p) => `${p.workload}: OOMKilled${p.pods > 1 ? ` (${p.pods} pods)` : ''}`,
  'pods.oom.cause': (p) =>
    `Container ${p.container} needs more memory than its ${p.limit} limit and is killed (OOMKilled, ${p.restarts} restarts). A restart will not help: raise the memory limit.`,
  'pods.oom.noLimit': (p) =>
    `Container ${p.container} was killed for lack of memory (OOMKilled, ${p.restarts} restarts) without a memory limit of its own: the node ran out. A restart will not help: set a fitting request and limit, or take load off the node.`,
  'pods.configChanged.cause': (p) =>
    `ConfigMap ${p.name} changed after the last start: a restart loads it right away. ${p.cause}`,
  'pods.terminating.title': (p) => `Pod ${p.pod} stuck in Terminating for ${p.age}`,
  'pods.terminating.notReady': (p) =>
    `Its node ${p.node} is NotReady: no kubelet confirms the end, so the pod stays and no replacement starts.`,
  'pods.terminating.nodeGone': (p) =>
    `Its node ${p.node} no longer exists: no kubelet confirms the end, so the pod stays and no replacement starts.`,
  'pods.finished.title': (p) => `${p.n} finished pod${p.n === 1 ? '' : 's'} in ${p.namespace}`,
  'pods.finished.cause': (p) =>
    `${[p.evicted ? `${p.evicted} evicted` : '', p.others ? `${p.others} failed or without a Job` : ''].filter(Boolean).join(', ')}: ${p.names}${p.more ? ` and ${p.more} more` : ''}. They no longer run and can go.`,
  'pods.pending.cause': (p) => `Not started for ${p.age}. ${p.message ?? ''}`.trim(),
  'workloads.title': (p) => `${p.workload}: ${p.ready}/${p.desired} ready`,
  'workloads.orphaned.title': (p) =>
    p.n === 1
      ? `An old pod does not belong to StatefulSet ${p.statefulSet}`
      : `${p.n} old pods do not belong to StatefulSet ${p.statefulSet}`,
  'workloads.orphaned.cause': (p) =>
    p.n === 1
      ? `${p.pods} comes from the deleted StatefulSet of the same name, but the new one's selector does not match its labels. It does not take it over and cannot create its own pod of that name. Delete the old pod when the new one should take over; its volumes stay.`
      : `${p.pods} come from the deleted StatefulSet of the same name, but the new one's selector does not match their labels. It does not take them over and cannot create its own pods of those names. Delete the old pods when the new one should take over; their volumes stay.`,
  'workloads.stuck': 'The rollout is stuck (ProgressDeadlineExceeded).',
  'workloads.noneReady.daemonSet': 'No pod of the DaemonSet is ready.',
  'workloads.noneReady.replica': 'No replica is ready.',
  'workloads.someNotReady': (p) => `${p.missing} of ${p.desired} not ready.`,
  'jobs.cron.title': (p) => `CronJob ${p.cron}: last run failed`,
  'jobs.job.title': (p) => `Job ${p.job} failed`,
  'jobs.failed': 'The job failed.',
  'pods.stat.running': 'Pods running',
  'pods.stat.cronJobs': 'CronJobs',
  'pods.stat.restarts': 'Restarts in total',
  'pods.summary.ok': (p) => `${n1(p.n, 'workload', 'workloads')} running cleanly`,
  'pods.summary.problems': (p) => `${n1(p.n, 'workload', 'workloads')} with problems`,

  'module.volumes.name': 'Volumes',
  'module.volumes.description': 'PVCs that are stuck, lost or filling up.',
  'volumes.lost.title': (p) => `PVC ${p.pvc} lost`,
  'volumes.lost.cause': 'Its PersistentVolume no longer exists.',
  'volumes.pending.title': (p) => `PVC ${p.pvc} pending for ${p.age}`,
  'volumes.pending.cause': (p) =>
    `No volume has been provisioned. StorageClass: ${p.storageClass ?? 'default'}. With WaitForFirstConsumer it waits until a pod uses it.`,
  'volumes.full.title': (p) => `Volume ${p.volume} is ${p.pct}% full`,
  'volumes.full.cause': (p) =>
    `${p.used} of ${p.total} used. It can be expanded if the StorageClass sets allowVolumeExpansion.`,
  'volumes.full.cnpg': (p) =>
    `${p.used} of ${p.total} used. The volume belongs to the CloudNativePG cluster ${p.cluster}: raise storage.size there and the operator resizes its volumes.`,
  'volumes.stat.bound': 'PVCs bound',
  'volumes.stat.reserved': 'Reserved',
  'volumes.stat.storageClasses': 'StorageClasses',
  'volumes.summary.ok': (p) => `${n1(p.n, 'volume', 'volumes')}, all bound`,
  'volumes.summary.problems': (p) => n1(p.n, 'volume problem', 'volume problems'),

  'module.pdb.name': 'Disruption budgets',
  'module.pdb.description': 'PodDisruptionBudgets that block node drains (kured, upgrades).',
  'pdb.title': (p) => `PDB ${p.pdb} blocks node drains`,
  'pdb.cause': (p) =>
    `${p.rule} with ${n1(p.pods, 'pod', 'pods')}: no disruption allowed. A drain (kured, upgrade) cannot get past this pod and waits until it gives up (kured after --drain-timeout, then no reboot). Add replicas or use maxUnavailable: 1.`,
  'pdb.cause.cnpgSingle': (p) =>
    `CloudNativePG cluster ${p.cluster} has a single instance: no replica the operator could switch the primary to. A drain (kured, upgrade) waits until it gives up. Use instances: 2 or more, or enablePDB: false.`,
  'pdb.stat.count': 'PDBs',
  'pdb.stat.blocking': 'Blocking drains',
  'pdb.summary.blocking': (p) => `${p.n} ${p.n === 1 ? 'blocks' : 'block'} node drains`,
  'pdb.summary.ok': (p) => `${n1(p.n, 'PDB', 'PDBs')}, none blocking`,

  'module.hpa.name': 'Autoscalers',
  'module.hpa.description': 'HorizontalPodAutoscalers at their limit or without metrics.',
  'hpa.noMetrics.title': (p) => `Autoscaler for ${p.target} gets no metrics`,
  'hpa.noMetrics.cause': (p) => `${p.message}. Without metrics the replica count stays where it is, even under load.`,
  'hpa.cannotScale.title': (p) => `Autoscaler for ${p.target} cannot scale`,
  'hpa.atMax.title': (p) => `${p.target} is at its maximum (${p.max} replicas)`,
  'hpa.atMax.cause': (p) =>
    `The autoscaler wants ${p.desired ?? 'more'} replicas but may not add them. Either the load is too high or maxReplicas is too low.`,
  'hpa.stat.count': 'Autoscalers',
  'hpa.stat.atMax': 'At maximum',
  'hpa.summary.problems': (p) => `${p.n} with problems`,
  'hpa.summary.ok': (p) => `${n1(p.n, 'autoscaler', 'autoscalers')} working`,

  'module.security.name': 'Security',
  'module.security.description':
    'Privileged containers, access to the node, root, missing memory limits and images without a fixed version.',
  'security.privileged.title': (p) => `${p.ns}: ${workloads(p.n)} with privileged containers`,
  'security.privileged.why':
    'A privileged container may do anything on its node: whoever takes it over takes over the machine.',
  'security.privileged.fix':
    'Remove securityContext.privileged; if the program needs devices or network rights, add only the capabilities it needs.',
  'security.host-access.title': (p) => `${p.ns}: ${workloads(p.n)} with access to the node`,
  'security.host-access.why':
    "hostNetwork, hostPID, hostIPC and hostPath open the node's network, processes or files to the pod.",
  'security.host-access.fix': 'Remove them where possible; use a PersistentVolume instead of hostPath for data.',
  'security.root.title': (p) => `${p.ns}: ${workloads(p.n)} may run as root`,
  'security.root.why':
    'Neither runAsNonRoot nor a runAsUser above 0 is set, so the image decides, and many images run as root.',
  'security.root.fix': 'Set securityContext.runAsNonRoot: true, plus runAsUser if the image has no user of its own.',
  'security.no-memory-limit.title': (p) => `${p.ns}: ${workloads(p.n)} without a memory limit`,
  'security.no-memory-limit.why':
    "Without a memory limit a container can use up the node's memory, and then the kernel kills some pod.",
  'security.no-memory-limit.fix': 'Set resources.limits.memory, for example to twice the usual usage.',
  'security.mutable-image.title': (p) => `${p.ns}: ${workloads(p.n)} with an image without a fixed version`,
  'security.mutable-image.why':
    'With latest or no tag, every restart can pull a different version, and nobody sees what is running.',
  'security.mutable-image.fix': 'Pin a version or a digest.',
  'security.host-access.short': 'access to the node',
  'security.root.short': 'may run as root',
  'security.no-memory-limit.short': 'no memory limit',
  'security.mutable-image.short': 'image without a fixed version',
  'security.privileged.short': 'privileged container',
  'security.accept.noReason': (p) =>
    `kubernanny.io/accept on ${p.names} names ${p.key} without a reason, so it still counts. Add a reason after the colon.`,
  'security.accept.how': (p) =>
    `Deliberate? Set the annotation kubernanny.io/accept: "${p.key}: <reason>" on the workload.`,
  'security.accept.title': (p) => `${p.ns}: kubernanny.io/accept not understood on ${workloads(p.n)}`,
  'security.accept.unknown': (p) => `${p.name}: unknown key ${p.keys}.`,
  'security.accept.refused': (p) => `${p.name}: ${p.keys} cannot be accepted, a privileged container stays a warning.`,
  'security.accept.keys': (p) =>
    `Allowed keys: ${p.keys}. Every entry needs a reason, for example "root: the image starts as root and drops privileges itself".`,
  'security.cause': (p) => `${p.why} Affected: ${p.affected}. ${p.fix}`,
  'security.affectedMore': (p) => `${p.names} and ${p.more} more`,
  'security.stat.findings': 'Findings',
  'security.stat.privileged': 'Privileged',
  'security.stat.namespaces': 'Namespaces with hints',
  'security.stat.exempt': 'Exempt',
  'security.stat.exemptValue': (p) => n1(p.n, 'system namespace', 'system namespaces'),
  'security.summary.ok': 'Nothing stands out',
  'security.summary.okAccepted': (p) => `Nothing stands out, ${p.n} accepted`,
  'security.summary.privileged': (p) => `Privileged containers in ${n1(p.n, 'namespace', 'namespaces')}`,
  'security.summary.hints': (p) => `${n1(p.n, 'hint', 'hints')} in ${n1(p.namespaces, 'namespace', 'namespaces')}`,

  'module.vulnerabilities.name': 'Known vulnerabilities',
  'module.vulnerabilities.description':
    'Compares only the Kubernetes version and the versions of 19 recognised components with OSV.dev, not your own images or their libraries. Trivy Operator in the cluster covers every image; Kubernanny reads its reports.',
  'vulnerabilities.privacy.osv':
    'Sends component names and versions to api.osv.dev (Google). No cluster data, no workload names.',
  'vulnerabilities.privacy.other': (p) =>
    `Sends component names and versions to ${p.host}. No cluster data, no workload names.`,
  'vulnerabilities.noDatabase': 'no vulnerability database configured',
  'vulnerabilities.unreachable': (p) => `${p.host} unreachable: ${p.message}`,
  'vulnerabilities.unexpectedAnswer': 'unexpected answer to querybatch',
  'vulnerabilities.level.critical': 'critical',
  'vulnerabilities.level.high': 'high',
  'vulnerabilities.level.medium': 'medium',
  'vulnerabilities.level.low': 'low',
  'vulnerabilities.level.unknown': 'unrated',
  'vulnerabilities.rated': (p) => `${p.level}, CVSS ${p.score.toFixed(1)}`,
  'vulnerabilities.advisory': (p) => `${p.id} (${p.rating})`,
  'vulnerabilities.worst.one': (p) => `${p.advisories.join(', ')}.`,
  'vulnerabilities.worst.many': (p) => `Most severe: ${p.advisories.join(', ')}.`,
  'vulnerabilities.fixed': (p) => `Fixed in ${p.version}.`,
  'vulnerabilities.fixedSome': (p) =>
    `Fixed in ${p.version}; ${p.open} ${p.open === 1 ? 'has' : 'have'} no update yet.`,
  'vulnerabilities.noFix': 'No update that fixes them is known yet.',
  'vulnerabilities.bundled':
    'It usually comes with your Kubernetes distribution, whose update normally brings the new version too.',
  'vulnerabilities.exposed': 'Reachable from outside through an ingress.',
  'vulnerabilities.title': (p) => `${p.name} ${p.version}: ${n1(p.n, 'known vulnerability', 'known vulnerabilities')}`,
  'vulnerabilities.stat.checked': 'Checked',
  'vulnerabilities.stat.versions': (p) => n1(p.n, 'version', 'versions'),
  'vulnerabilities.stat.critical': 'Critical',
  'vulnerabilities.stat.high': 'High',
  'vulnerabilities.stat.medium': 'Medium',
  'vulnerabilities.stat.lowOrUnrated': 'Low or unrated',
  'vulnerabilities.stat.unmatched': 'Not looked up',
  'vulnerabilities.stat.accepted': 'Marked as not applicable',
  'vulnerabilities.acceptedNote': (p) => `${p.n} more marked as not applicable.`,
  'vulnerabilities.summary.none': (p) =>
    `No known vulnerabilities in ${n1(p.n, 'version', 'versions')}, Kubernetes and recognised components only`,
  'vulnerabilities.summary.noneTrivy': (p) =>
    `No known vulnerabilities in ${n1(p.n, 'version', 'versions')}, Trivy Operator covers every image`,
  'vulnerabilities.stat.scope': 'Compares',
  'vulnerabilities.scope': (p) => `Kubernetes and ${p.n} recognised components, not your own images`,
  'vulnerabilities.stat.everyImage': 'Every image',
  'vulnerabilities.trivy.missing':
    'For every image, including your own: install Trivy Operator; Kubernanny reads its reports',
  'vulnerabilities.trivy.found': 'Trivy Operator found: every image is covered',
  'vulnerabilities.trivy.off': 'Trivy Operator found, its check is switched off',
  'vulnerabilities.stat.byTrivy': 'Left to Trivy Operator',
  'vulnerabilities.summary.affected': (p) => `${n1(p.n, 'component', 'components')} with known vulnerabilities`,
  'vulnerabilities.summary.stale': (p) => `${p.summary} (as of ${p.age} ago, ${p.host} unreachable right now)`,

  'integration.noServiceOnPort': (p) => `No service with port ${p.port} found`,
  'integration.noService': 'No service found',
  'integration.noReachableService': 'No reachable service found',

  'longhorn.volume.title': (p) => `Volume ${p.volume} ${p.robustness}`,
  'longhorn.volume.faulted': (p) =>
    `No healthy replica left. The volume cannot be used${p.users ? ` (${p.users})` : ''}.`,
  'longhorn.volume.degraded': (p) =>
    `Fewer healthy replicas than the ${p.replicas} requested. Longhorn rebuilds them as long as a node has room.`,
  'longhorn.node.title': (p) => `Longhorn node ${p.node} not ready`,
  'longhorn.node.cause': 'The Longhorn manager on the node does not answer.',
  'longhorn.capacity.title': (p) => `Longhorn: only ${p.free} free`,
  'longhorn.capacity.cause': (p) => `${p.pct}% of the disks used. New replicas will soon find no room.`,
  'longhorn.backupTarget.title': 'Longhorn cannot reach its backup target',
  'longhorn.backupTarget.cause': (p) =>
    `${p.url}: ${p.reason ?? 'unavailable'}. No volume backups run until it is back.`,
  'longhorn.backup.failed.title': (p) => `Backup of volume ${p.volume} failed`,
  'longhorn.backup.failed.cause': 'Longhorn reports Error.',
  'longhorn.backup.old.title': (p) => `Last backup of volume ${p.volume} was ${p.age} ago`,
  'longhorn.backup.none.title': (p) => `Volume ${p.volume} has no successful backup`,
  'longhorn.backup.old.cause':
    'The RecurringJob for backups seems to have stopped, or the volume is no longer assigned to it.',
  'longhorn.backup.cronjob.cause':
    "Only a CronJob uses the volume, so it is attached only while a job runs. Longhorn's RecurringJobs skip detached volumes: the nightly backup works only when a job happens to run. Fix: set Longhorn's allow-recurring-job-while-volume-detached to true, and Longhorn attaches the volume for the backup itself.",
  'longhorn.backup.cronjob.settingOn.cause':
    "Only a CronJob uses the volume, so it is attached only while a job runs. Longhorn's allow-recurring-job-while-volume-detached is on, so the nightly backup attaches the volume itself. If it was only just turned on, the next nightly backup catches up. Otherwise the RecurringJob for backups has stopped, or the volume is no longer assigned to it.",
  'longhorn.backup.detached.cause':
    "The volume is not attached. Longhorn's RecurringJobs skip detached volumes (setting allow-recurring-job-while-volume-detached), and nothing writes to it either.",
  'longhorn.stat.orphaned': 'Backups of deleted volumes',
  'longhorn.orphaned.value': (p) => `${p.backups} (${n1(p.volumes, 'volume', 'volumes')})`,
  'longhorn.stat.healthy': 'Healthy volumes',
  'longhorn.stat.total': 'Volumes in total',
  'longhorn.stat.diskFree': 'Disk free',
  'longhorn.stat.scheduled': 'Committed',
  'longhorn.stat.nodes': 'Longhorn nodes',
  'longhorn.stat.backupTarget': 'Backup target',
  'longhorn.target.unreachable': 'unreachable',
  'longhorn.target.reachable': 'reachable',
  'longhorn.summary.ok': (p) => `${n1(p.n, 'volume', 'volumes')} attached, all replicas healthy`,

  'certificates.expired.title': (p) => `Certificate ${p.host} has expired`,
  'certificates.expired.cause': (p) => `Expired ${p.age} ago. ${p.message ?? ''}`.trim(),
  'certificates.notReady.title': (p) => `Certificate ${p.host} not ready`,
  'certificates.notReady.cause': 'cert-manager reports Ready=False.',
  'certificates.expiring.title': (p) => `Certificate ${p.host} expires in ${p.age}`,
  'certificates.expiring.cause': (p) =>
    `Automatic renewal should have kicked in long ago${p.planned ? ` (planned: ${p.planned})` : ''}. Check the cert-manager logs and the challenges.`,
  'certificates.issuer.title': (p) => `ClusterIssuer ${p.issuer} not ready`,
  'certificates.issuer.cause': 'New certificates cannot be issued.',
  'certificates.stat.ready': 'Certificates ready',
  'certificates.stat.issuers': 'ClusterIssuers',
  'certificates.stat.nextExpiry': 'Next expiry',
  'certificates.nextExpiry': (p) => `${p.host} in ${p.age}`,
  'certificates.summary.ok': (p) => `${n1(p.n, 'certificate', 'certificates')} valid`,

  'argocd.health.title': (p) => `Argo CD app ${p.app} ${p.health}`,
  'argocd.health.cause': (p) => `Health is ${p.health}.`,
  'argocd.opStuck.title': (p) => `Sync of ${p.app} running for ${p.age}`,
  'argocd.opStuck.cause': 'The operation does not finish, and while it runs no other sync starts.',
  'argocd.syncFailed.title': (p) => `Sync of ${p.app} failed`,
  'argocd.syncFailed.cause': 'The last operation failed.',
  'argocd.drift.title': (p) => `Argo CD app ${p.app} has drifted from Git`,
  'argocd.drift.cause':
    'Automated sync is on, yet the cluster differs: a sync is stuck, or something changes a resource outside Git.',
  'argocd.pending.title': (p) => `Argo CD app ${p.app}: change waiting for sync`,
  'argocd.pending.longCause': (p) =>
    `Manual sync: Git has a change, and the last sync was ${p.age} ago. Forgotten? "Ready to sync" lists what changes.`,
  'argocd.comparison.title': (p) => `Argo CD cannot compare ${p.app}`,
  'argocd.stat.apps': 'Apps',
  'argocd.stat.synced': 'Synced',
  'argocd.stat.healthy': 'Healthy',
  'argocd.stat.automated': 'Automated sync',
  'argocd.summary.ok': (p) => `${n1(p.n, 'app', 'apps')} in sync and healthy`,
  'argocd.summary.waiting': (p) => (p.n === 1 ? '1 app ready to sync' : `${p.n} apps ready to sync`),
  'argocd.summary.problems': (p) => `${p.outOfSync} out of sync, ${p.unhealthy} not healthy`,

  'cnpg.noInstance.title': (p) => `Postgres ${p.cluster} has no ready instance`,
  'cnpg.noInstance.cause': 'No instance is ready.',
  'cnpg.instances.title': (p) => `Postgres ${p.cluster}: ${p.ready}/${p.wanted} instances ready`,
  'cnpg.instances.cause': 'Not all instances are ready.',
  'cnpg.archiving.title': (p) => `WAL archiving of ${p.cluster} is failing`,
  'cnpg.archiving.cause': (p) =>
    `${p.message ?? ''} The primary keeps every WAL segment it could not upload until its volume is full.`.trim(),
  'cnpg.backupFailed.title': (p) => `Last backup of ${p.cluster} failed`,
  'cnpg.noBackup.title': (p) => `Postgres ${p.cluster}: no backup yet`,
  'cnpg.noBackup.cause': 'Backups are configured, but there is no successful base backup.',
  'cnpg.oldBackup.title': (p) => `Last backup of ${p.cluster} was ${p.age} ago`,
  'cnpg.oldBackup.failing': (p) => `Failing since then, most recently at ${p.at}.`,
  'cnpg.oldBackup.expected': (p) => `Expected at least every ${p.hours} h. Is the ScheduledBackup still running?`,
  'cnpg.stat.clusters': 'Clusters',
  'cnpg.stat.instancesReady': 'Instances ready',
  'cnpg.stat.oldestBackup': 'Oldest last backup',
  'cnpg.summary.ok': (p) => `${n1(p.n, 'cluster', 'clusters')}, backups up to date`,

  'alerts.cause': 'A Prometheus rule is firing.',
  'alertmanager.stat.firing': 'Firing',
  'alertmanager.stat.critical': 'Of which critical',
  'alertmanager.stat.silenced': 'Silenced',
  'alertmanager.summary.none': 'No alerts',
  'alertmanager.summary.firing': (p) => `${n1(p.n, 'alert', 'alerts')} firing`,
  'prometheus.down.title': (p) => `Scrape target ${p.job} down (${p.n})`,
  'prometheus.down.cause': (p) => `Prometheus cannot reach ${p.targets}. Their metrics and alerts are missing.`,
  'prometheus.stat.reachable': 'Targets reachable',
  'prometheus.stat.jobs': 'Jobs',
  'prometheus.stat.series': 'Time series',
  'prometheus.summary.ok': (p) => `${n1(p.n, 'target', 'targets')}, all reachable`,
  'prometheus.summary.down': (p) => `${p.down} of ${p.total} targets down`,
  'grafana.database.title': 'Grafana cannot reach its database',
  'grafana.database.cause': (p) => `/api/health reports database: ${p.state ?? 'unknown'}.`,
  'grafana.summary.ok': 'Reachable, database ok',
  'grafana.summary.noDatabase': 'Database unreachable',
  'loki.notReady.title': 'Loki not ready',
  'loki.stat.linesPerSecond': 'Lines/s',
  'loki.summary.ok': 'Accepting logs',
  'loki.summary.notReady': 'Not ready',

  'kured.stat.rebooting': 'Rebooting now',
  'kured.lock.title': (p) => `kured lock held for ${p.age}`,
  'kured.lock.cause': (p) =>
    `${p.node} holds the reboot lock. Until it lets go, no other node reboots and security updates wait.`,
  'kured.summary.rebooting': (p) => `Rebooting ${p.node}`,
  'kured.summary.waiting': (p) => `${n1(p.n, 'node waits', 'nodes wait')} for the next window`,
  'kured.summary.none': 'No reboot needed',
  'kured.summary.idle': 'No reboot in progress',
  'upgrade.unresolved.title': (p) => `Upgrade plan ${p.plan}: version cannot be resolved`,
  'upgrade.summary.running': 'Upgrade running',
  'upgrade.summary.ok': (p) => `${n1(p.n, 'plan', 'plans')}, nothing pending`,
  'metricsServer.noValues.title': 'metrics-server returns no figures',
  'metricsServer.noValues.cause':
    'kubectl top, HPAs and the usage figures in Kubernanny are missing. Often --kubelet-insecure-tls is missing or the APIService is unavailable.',
  'metricsServer.stat.nodes': 'Nodes with figures',
  'metricsServer.summary.ok': 'Delivering usage figures',
  'metricsServer.summary.none': 'No figures',

  'velero.manual': '(manual)',
  'velero.failed.title': (p) => `Velero backup ${p.schedule}: ${p.phase}`,
  'velero.failed.cause': (p) =>
    `${n1(p.errors, 'error', 'errors')}, ${n1(p.warnings, 'warning', 'warnings')}. velero backup logs ${p.backup}`,
  'velero.old.title': (p) => `Velero backup ${p.schedule} was ${p.age} ago`,
  'velero.old.cause': 'The schedule no longer runs as expected.',
  'velero.summary.ok': (p) => `${n1(p.n, 'schedule', 'schedules')}, last runs ok`,

  'ready.notReady.title': (p) => `${p.kind} ${p.name} not ready`,
  'ready.notReady.cause': (p) => `${p.label} reports ${p.condition}.`,
  'ready.stat.value': (p) => `${p.ready}/${p.total} ready`,
  'ready.summary.ok': 'All ready',
  'ready.summary.problems': (p) => `${p.n} not ready`,
  'ready.forbidden': (p) => `No permission to read ${p.kinds}. Is the Helm chart as new as the agent?`,
  'ready.noApi': (p) => `Found no API version the agent knows (${p.kinds}).`,
  'ready.summary.pending': (p) => `${p.n} without a status from the controller yet`,

  'history.cpu': 'CPU',
  'history.memory': 'Memory',
  'history.netIn': 'Network in',
  'history.netOut': 'Network out',
  'history.restarts': 'Container restarts',
  'history.etcdFsync': 'etcd WAL fsync p99',
  'history.apiserverP99': 'API server p99',

  'action.restart.label': 'Restart workloads',
  'action.restart.description': 'Restart the Deployment, StatefulSet or DaemonSet behind a problem.',
  'action.argocd-sync.label': 'Argo CD: sync',
  'action.argocd-sync.description': 'Sync an app that is out of sync.',
  'action.argocd-refresh.label': 'Argo CD: hard refresh',
  'action.argocd-refresh.description': "Re-read an app's state from Git.",
  'action.cnpg-backup.label': 'CloudNativePG: backup',
  'action.cnpg-backup.description': 'Start an overdue backup right away.',
  'action.logs.label': 'Read logs',
  'action.logs.description': 'Show the last lines of a crashed pod.',
  'action.restart.effect': 'May set the restartedAt annotation on the affected workload, like kubectl rollout restart.',
  'action.argocd-sync.effect':
    "May start a sync of the affected Argo CD app (a patch of its operation field), with the app's own sync options and, when chosen, Server-Side Apply.",
  'action.argocd-refresh.effect': 'May set the annotation argocd.argoproj.io/refresh=hard on the affected app.',
  'action.argocd-rollback.label': 'Argo CD: roll back',
  'action.argocd-rollback.description':
    'Take a manual-sync app back to a state it was deployed in before, also without a problem.',
  'action.argocd-rollback.effect':
    'May start a sync of a manual-sync app to a revision from its own history (same source, a patch of its operation field). Only with actions.enabled in the Helm chart.',
  'action.cnpg-backup.effect': 'May create one Backup object for the affected database cluster.',
  'action.logs.effect': 'Only reads the last 300 lines of the pod an issue names; changes nothing.',
  'action.uncordon.label': 'Uncordon nodes',
  'action.uncordon.description':
    'Open a node that has been cordoned for a long time without a reason to new pods again.',
  'action.uncordon.effect':
    'May set spec.unschedulable to false on the node concerned, like kubectl uncordon. Nothing else on nodes.',
  'action.job-rerun.label': 'Run jobs again',
  'action.job-rerun.description':
    "Start a failed job again: from the CronJob's template, or as a copy of a stand-alone job.",
  'action.job-rerun.effect':
    'May create Jobs (like kubectl create job --from=cronjob/…). Only with actions.enabled in the Helm chart.',
  'action.job-delete.label': 'Delete failed jobs',
  'action.job-delete.description':
    'Delete a failed job with its pods, so its warning and alerts on it go. The CronJob stays and runs on schedule.',
  'action.job-delete.effect':
    'May delete Jobs whose Failed condition is set, like kubectl delete job. The admission policy allows nothing else.',
  'action.reconcile-now.label': 'Reconcile now',
  'action.reconcile-now.description':
    'Ask Flux, External Secrets, Infisical or cert-manager to reconcile an object with a problem right away.',
  'action.reconcile-now.effect':
    'May set an annotation on the object concerned (Flux requestedAt, External Secrets force-sync, Infisical) or have a certificate renewed like cmctl renew.',
  'action.cleanup-pods.label': 'Clean up finished pods',
  'action.cleanup-pods.description': 'Delete the failed and evicted pods of a namespace. Never running ones.',
  'action.cleanup-pods.effect':
    'May delete pods that have finished (Failed, or Succeeded without a Job). The admission policy allows nothing else.',
  'action.force-delete-terminating.label': 'Remove stuck pods',
  'action.force-delete-terminating.description': 'Delete a pod stuck in Terminating on a failed node right away.',
  'action.force-delete-terminating.effect':
    'May remove pods that are already being deleted, without waiting. Only with actions.enabled in the Helm chart.',
  'action.longhorn-backup.label': 'Longhorn: backup',
  'action.longhorn-backup.description': 'Take a snapshot and a backup of a volume whose backup is too old, right away.',
  'action.longhorn-backup.effect': 'May create a Longhorn snapshot and a backup object for the volume concerned.',
  'action.velero-backup.label': 'Velero: backup',
  'action.velero-backup.description': "Start a backup from a schedule's template right away.",
  'action.velero-backup.effect':
    'May read the schedule and create a backup object from it, like velero backup create --from-schedule.',
  'action.argocd-terminate-op.label': 'Argo CD: stop sync',
  'action.argocd-terminate-op.description': 'End a sync that has been running for more than 30 minutes.',
  'action.argocd-terminate-op.effect':
    'May set status.operationState.phase to Terminating on the app concerned, like argocd app terminate-op. Only with actions.enabled in the Helm chart.',
  'action.argocd-sync-prune.label': 'Argo CD: sync with deletion',
  'action.argocd-sync-prune.description':
    'Offer, when syncing, to delete resources that are no longer in the repo. The dialog lists each one and asks again.',
  'action.argocd-sync-prune.effect':
    'May start a sync with prune: Argo CD then deletes exactly the resources of the app it reports as no longer in the repo. Only with actions.enabled in the Helm chart.',
  'action.argocd-sync-replace.label': 'Argo CD: sync with replace',
  'action.argocd-sync-replace.description':
    'When Kubernetes refused the last sync (a duplicate port name, say), offer to replace the objects instead of patching them.',
  'action.argocd-sync-replace.effect':
    'May start a sync with Replace=true: Argo CD writes every object of the app with kubectl replace, exactly as Git has it. Fields others have set are lost. Only with actions.enabled in the Helm chart.',
  'action.config-change-hint.label': 'Spot changed ConfigMaps',
  'action.config-change-hint.description':
    'For a crashing pod, check whether a ConfigMap of its environment changed after its start, and then offer the restart as the fix.',
  'action.config-change-hint.effect':
    'May read ConfigMaps across the cluster (get). Kubernanny asks only for their metadata, but the permission reaches their contents. Only with actions.enabled in the Helm chart.',
  'action.pvc-expand.label': 'Grow volumes',
  'action.pvc-expand.description': 'Grow a volume that is almost full by a quarter, when its StorageClass allows it.',
  'action.pvc-expand.effect':
    'May raise the requested size of the PVC concerned (by half at most). Only with actions.enabled in the Helm chart.',
  'action.statefulset-recreate.label': 'Recreate StatefulSets',
  'action.statefulset-recreate.description':
    'When Kubernetes refuses a change to a StatefulSet (such as to volumeClaimTemplates), delete it without its pods and sync the Argo CD app, which creates it anew.',
  'action.statefulset-recreate.effect':
    'May delete a StatefulSet Argo CD manages with propagationPolicy Orphan: pods and volumes stay, then a sync of the app. Only with actions.enabled in the Helm chart.',
  'action.done.sync': (p) => `Sync of ${p.app} started.`,
  'action.done.syncWith': (p) => `Sync of ${p.app} started (${p.options}).`,
  'action.done.refresh': (p) => `Hard refresh of ${p.app} requested.`,
  'action.done.restart': (p) => `Restarting ${p.kind} ${p.name}.`,
  'action.done.backup': (p) => `Backup of ${p.cluster} started.`,
  'action.done.rollback': (p) => `Rolling ${p.app} back to ${p.revision}.`,
  'action.done.uncordon': (p) => `${p.node} takes pods again.`,
  'action.done.jobRerunCron': (p) => `New job from ${p.cron} started.`,
  'action.done.jobRerun': (p) => `Running ${p.job} again.`,
  'action.done.jobDelete': (p) => `${p.job} deleted.`,
  'action.done.reconcile': (p) => `Reconciling ${p.kind} ${p.name}.`,
  'action.done.renew': (p) => `Certificate ${p.name} is being reissued.`,
  'action.done.cleanupPods': (p) => `Deleted ${p.n} pod${p.n === 1 ? '' : 's'} in ${p.namespace}.`,
  'action.done.forceDelete': (p) => `${p.pod} removed.`,
  'action.done.longhornBackup': (p) => `Backup of ${p.volume} started.`,
  'action.done.veleroBackup': (p) => `Backup from ${p.schedule} started.`,
  'action.done.terminateOp': (p) => `Stopping the sync of ${p.app}.`,
  'action.done.recreate': (p) =>
    `${p.target} deleted, its pods keep running. Sync of ${p.app} started: Argo CD creates it anew.`,
  'action.done.recreatePending': (p) =>
    `${p.target} is being deleted, its pods keep running. Start a sync of ${p.app} in a moment, and Argo CD creates it anew.`,
  'action.done.pvcExpand': (p) => `Growing ${p.pvc} to ${p.size}.`,

  'error.actionDisabled': "This action is switched off (in the cluster's settings).",
  'error.issueGone': 'The problem no longer exists.',
  'error.actionNotOffered': (p) => `This problem does not offer the action ${p.type}.`,
  'error.useLogsRoute': 'Fetch logs with GET …/logs.',
  'error.actionUnknown': (p) => `Unknown action ${p.type}.`,
  'error.veleroHooks': (p) =>
    `The schedule ${p.schedule} uses ${p.fields}. Kubernanny does not start such backups: the admission policy cannot compare them with the schedule. Start it with velero backup create --from-schedule.`,
  'error.jobPrivileged': (p) =>
    `${p.job} needs ${p.what}. Kubernanny does not create such jobs. Start it with kubectl create job.`,
  'error.recreateNotManaged': (p) =>
    `${p.target} does not belong to the Argo CD app ${p.app} (any more). The agent does not delete it.`,
  'error.recreateRetention': (p) =>
    `${p.target} deletes its volumes when it is deleted (persistentVolumeClaimRetentionPolicy whenDeleted: Delete). So the agent does not delete it.`,
  'error.targetChanged': 'The object has changed in the meantime. Reload and take another look.',
  'error.pruneChanged':
    'Argo CD would now delete other resources than the ones confirmed. Reload and look at the list again.',
  'error.optionNotOffered': (p) => `This sync does not offer the option ${p.option} right now.`,
  'error.optionsUnsupported': 'Only an Argo CD sync takes options.',
  'error.optionsInvalid': 'The options are invalid: allowed are prune (a list), serverSideApply and replace.',
  'error.issueMissing': 'The parameter issue is missing.',
  'error.deviceNotFound': 'Device not found.',
  'error.adminOnly': 'Only through the admin CLI in the pod.',
  'error.bodyMissing': 'The body is missing.',
  'error.notificationsLocked':
    'Notifications are switched off in the Helm chart (checks.disabled: [notifications]); nothing is sent.',
  'error.notifyTestFailed': (p) => `The test message did not arrive: ${p.error}`,
  'error.noChannel': 'No channel set up. Set NTFY_URL or WEBHOOK_URL on the agent, or turn on push for a device.',
  'error.pushOff':
    'Push to the app is switched off in the deployment (APP_PUSH=off) and can only be switched on there.',
  'error.pushDeviceOnly': 'Push can only be set up for a paired device.',
  'error.pushNoRelay': 'Push to the app needs the agent to use a relay (RELAY_URL).',
  'error.pushInvalid':
    'The push registration is incomplete: token, platform (ios or android) and key are missing or invalid.',
  'error.pushNotRegistered': 'Push is not set up for this device.',
  'error.e2eRequired': 'Only through the encrypted channel (POST /api/e2e).',
  'error.moduleUnknown': (p) => `Unknown module ${p.id}.`,
  'error.settingLocked': (p) => `${p.id} is switched off in the Helm chart and can only be switched on there.`,
  'error.notificationsBoolean': 'notifications must be true or false.',
  'error.silenceHours': (p) => `Silencing works for ${p.hours} hours.`,
  'error.maintenanceHours': (p) => `A maintenance window lasts ${p.hours} hours.`,
  'error.silenceLimit': 'Too many silenced problems.',
  'error.acceptLocked':
    'Marking advisories as not applicable is switched off for this install (vulnerabilities.allowAccept).',
  'error.vulnerabilitiesOff': 'The known vulnerabilities module is off.',
  'error.argocdOff': 'The Argo CD module is off.',
  'error.rollbackTarget': 'Namespace, app and a history id (a whole number) are needed.',
  'error.rollbackRateLimited': 'This app was rolled back moments ago. At most once in 5 minutes.',
  'error.rollbackAppNotFound': 'There is no such Argo CD app.',
  'error.ROLLBACK_AUTOMATED':
    'The app syncs automatically. Argo CD would sync straight back to Git, so there is no rollback.',
  'error.ROLLBACK_MULTI_SOURCE': 'The app has several sources (spec.sources). A rollback needs a single source.',
  'error.ROLLBACK_NO_SOURCE': 'The app has no source (spec.source).',
  'error.ROLLBACK_RUNNING': 'An operation is running for the app. Wait until it is done.',
  'error.ROLLBACK_HISTORY_NOT_FOUND': 'The app has no such state in its history.',
  'error.ROLLBACK_REVISION': 'The revision of that state does not look like a commit or a chart version.',
  'error.ROLLBACK_CURRENT': 'That state is already deployed.',
  'error.ROLLBACK_OTHER_SOURCE':
    'That state came from a different source than the app has now. Kubernanny never rolls back to another repository.',
  'error.acceptDays': (p) => `Marking works for ${p.days} days.`,
  'error.acceptReason': 'The reason must be text.',
  'error.acceptLimit': 'Too many advisories marked as not applicable.',
  'error.acceptTarget': 'Component or advisory missing or not valid.',
  'error.advisoryNotFound': 'This advisory is not reported for this component right now.',
  'error.clockSkew': "The device's clock is too far off.",
  'error.deviceUnknown': 'This device is not paired (any more).',
  'error.unknownPath': 'Unknown path.',
  'error.pairingUnavailable':
    'The agent cannot store keys (check the RBAC for the Secrets kubernanny-identity and kubernanny-devices).',
  'error.pairingCodeInvalid': 'The code is wrong, expired or already used.',
  'error.pairingRateLimited':
    'Too many wrong pairing codes in a short time. Check the code and try again in a few minutes.',
  'error.deviceNotSaved': 'The device could not be saved.',
  'error.internal': 'The agent could not carry out the request internally. Please try again in a moment.',
  'agent.unreachable.title': 'Kubernanny cannot read the cluster',
  'agent.unreachable.cause': (p) =>
    `The API server has not answered the agent for several runs: ${p.error}. What you see is from the last successful run.`,
  'device.defaultName': 'Device',

  'push.minimal.critical': (p) => `${p.n} critical`,
  'push.minimal.warnings': (p) => n1(p.n, 'warning', 'warnings'),
  'push.minimal.resolved': (p) => `${p.n} resolved`,
  'push.minimal.titleResolved': (p) => `${p.cluster}: problem resolved`,
  'push.minimal.titleNew': (p) => `${p.cluster}: new problems`,
  'push.minimal.body': (p) => `${p.parts.join(', ')}. Details in Kubernanny.`,
  'push.resolvedLine': (p) => `✅ resolved: ${p.title}`,
  'push.more': (p) => `… and ${p.n} more`,
  'push.title.resolved': (p) => `${p.cluster}: ${p.n === 1 ? 'problem resolved' : `${p.n} problems resolved`}`,
  'push.title.many': (p) => `${p.cluster}: ${p.n} problems`,
  'push.test.title': (p) => `${p.cluster}: test message`,
  'push.test.body': 'Kubernanny can reach you.',
  'push.deadman.title': (p) => `${p.cluster}: Kubernanny is silent`,
  'push.deadman.body': (p) => `No word from Kubernanny for ${p.minutes} min. Check the cluster or the agent.`,
  'push.deadman.backTitle': (p) => `${p.cluster}: Kubernanny is reachable again`,
  'push.deadman.backBody': (p) => `It was gone for ${p.minutes} min.`,
  'push.security.title': (p) => `${p.cluster}: security-relevant change`,
  'push.security.notificationsOff': (p) => `${p.by} switched notifications off.`,
  'push.security.moduleOff': (p) => `${p.by} switched the module ${p.id} off.`,
  'push.security.moduleOn': (p) => `${p.by} switched the module ${p.id} on. It sends data out of the cluster.`,
  'push.security.actionOff': (p) => `${p.by} switched the action ${p.id} off.`,
  'push.security.maintenance': (p) => `${p.by} started a maintenance window of ${n1(p.hours, 'hour', 'hours')}.`,
  'push.security.deviceRevoked': (p) => `${p.by} removed the device ${p.device}.`,
  'push.security.devicePaired': (p) => `A new device was paired: ${p.by}.`,
  'push.security.advisoryAccepted': (p) =>
    `${p.by} marked ${p.advisory} on ${p.component} as not applicable for ${p.days} days.`,
  'push.security.silenced': (p) =>
    `${p.by} silenced the critical issue ${p.issue} for ${n1(p.hours, 'hour', 'hours')}.`,
  'push.security.rolledBack': (p) => `${p.by} rolled the Argo CD app ${p.app} back from ${p.from} to ${p.to}.`,
  'push.security.minimal': "A paired device changed a security-relevant setting. Details in the agent's audit log.",
  'push.security.advice':
    'Not you? Remove that device from another paired device (Paired devices) and check the settings.',
  'digest.title': (p) => `${p.cluster}: weekly report`,
  'digest.partial': (p) => ` (the last ${p.age}, since the agent started)`,
  'digest.none': (p) => `No problems in the last 7 days${p.partial}.`,
  'digest.summary': (p) =>
    `${n1(p.n, 'problem', 'problems')} in the last 7 days${p.partial}, ${p.critical} of them critical. Open now: ${p.open}.`,
  'digest.longest': 'Longest:',
  'digest.episode': (p) => `${p.title} (${p.duration})`,
  'digest.episodeOpen': (p) => `${p.title} (${p.duration}, still open)`,
  'digest.episodeFlapping': (p) => `${p.title} (flapping: ${p.n} times in ${p.duration})`,

  // ---------- Operating system of the nodes (end of support) ----------
  'module.os-support.name': 'Operating system of the nodes',
  'module.os-support.description': 'Whether the operating system of every node still gets security updates.',
  'osSupport.ended.title': (p) => `${p.os} no longer gets updates`,
  'osSupport.ending.title': (p) => `${p.os}: updates end in ${p.age}`,
  'osSupport.cause.nodes': (p) => `Affected: ${p.nodes}${p.more > 0 ? ` and ${p.more} more` : ''}.`,
  'osSupport.cause.ended': (p) => `There have been no free security updates for it since ${p.date}.`,
  'osSupport.cause.ending': (p) => `Free security updates for it end on ${p.date}.`,
  'osSupport.cause.next': (p) =>
    `Move the nodes to a maintained version, e.g. ${p.next}, one after the other: drain, upgrade or reinstall, uncordon.`,
  'osSupport.cause.newer':
    'Move the nodes to a maintained version, one after the other: drain, upgrade or reinstall, uncordon.',
  'osSupport.cause.extended': (p) =>
    `With the vendor's extended support there are updates until ${p.date}. If you have it, you can mute this problem.`,
  'osSupport.stat.eol': (p) => `${p.os}, updates until`,
  'osSupport.stat.unknown': 'Cannot be judged',
  'osSupport.date': (p) => p.date,
  'osSupport.summary.ok': (p) => `Updates until at least ${p.date}`,
  'osSupport.summary.unknown': 'Operating system not in the built-in list',

  // ---------- Kubernetes support (end of life) ----------
  'module.kubernetes-support.name': 'Kubernetes version',
  'module.kubernetes-support.description': 'Whether the Kubernetes version still gets security fixes.',
  'kubernetesSupport.ended.title': (p) => `Kubernetes ${p.version} no longer gets updates`,
  'kubernetesSupport.ending.title': (p) => `Kubernetes ${p.version}: support ends in ${p.age}`,
  'kubernetesSupport.cause.ended': (p) =>
    `The Kubernetes project stopped maintaining ${p.version} on ${p.date}, so security holes stay open.`,
  'kubernetesSupport.cause.endedLongAgo': (p) =>
    `The Kubernetes project stopped maintaining ${p.version} long ago, so security holes stay open.`,
  'kubernetesSupport.cause.ending': (p) => `The Kubernetes project maintains ${p.version} only until ${p.date}.`,
  'kubernetesSupport.cause.next': (p) => `Upgrade to ${p.next} or newer, one minor version at a time.`,
  'kubernetesSupport.cause.newer': 'Upgrade to a newer minor version, one at a time.',
  'kubernetesSupport.cause.guide': (p) => `Guide: ${p.guide}`,
  'kubernetesSupport.stat.eol': 'Maintained until',
  'kubernetesSupport.stat.newest': 'Newest known version',
  'kubernetesSupport.date': (p) => p.date,
  'kubernetesSupport.summary.ok': (p) => `Maintained until ${p.date}`,
  'kubernetesSupport.summary.unknown': (p) => `${p.version} is newer than the built-in list`,
  'kubernetesSupport.summary.noVersion': 'Version not readable',
  'kubernetesSupport.deprecated.title': (p) =>
    p.n === 1
      ? `An API in use is gone in Kubernetes ${p.release}`
      : `${p.n} APIs in use are gone in Kubernetes ${p.release}`,
  'kubernetesSupport.deprecated.cause': (p) =>
    `Since the API server last started, something asked for ${p.apis}; ${p.release} removes them. The API server's audit log names what asked (a chart, an operator, a script). Move it over first, then upgrade.`,
  'kubernetesSupport.stat.deprecated': 'Deprecated APIs in use',

  // ---------- Gatus, Uptime Kuma ----------
  'uptime.stat.api': 'API',
  'uptime.stat.up': 'Up',
  'uptime.stat.down': 'Down',
  'uptime.stat.other': 'No result',
  'uptime.summary.ok': (p) => `${n1(p.n, 'endpoint', 'endpoints')} up`,
  'gatus.down.title': (p) => `Gatus group ${p.group}: ${n1(p.n, 'endpoint', 'endpoints')} down`,
  'gatus.down.titleUngrouped': (p) => `Gatus: ${n1(p.n, 'endpoint', 'endpoints')} down`,
  'gatus.down.cause': (p) =>
    `Gatus says the latest check failed: ${p.endpoints.join(', ')}.${p.error ? ` Gatus reports: ${p.error}` : p.condition ? ` Not met: ${p.condition}` : ''}`,
  'gatus.protected': 'protected by a login',
  'gatus.summary.protected': 'The API asks for a login, only the pods are checked',
  'uptimeKuma.down.title': (p) => `Uptime Kuma, ${p.group}: ${n1(p.n, 'monitor', 'monitors')} down`,
  'uptimeKuma.down.cause': (p) => `Uptime Kuma says the latest heartbeat failed: ${p.monitors.join(', ')}.`,
  'uptimeKuma.summary.ok': (p) => `${n1(p.n, 'monitor', 'monitors')} up`,
  'uptimeKuma.stat.statusPage': 'Status page',
  'uptimeKuma.stat.notConfigured': 'not set up (UPTIME_KUMA_STATUS_PAGE)',

  // ---------- Rook Ceph ----------
  'rookCeph.health.warnTitle': (p) => `Ceph ${p.name}: HEALTH_WARN`,
  'rookCeph.health.errTitle': (p) => `Ceph ${p.name}: HEALTH_ERR`,
  'rookCeph.health.cause': (p) =>
    `Ceph reports: ${p.details.join('; ')}${p.more ? ` (and ${p.more} more)` : ''}. Details: ceph health detail in the toolbox.`,
  'rookCeph.health.noDetails': 'Ceph reports a problem without details. Details: ceph health detail in the toolbox.',
  'rookCeph.capacity.title': (p) => `Ceph ${p.name} is ${p.pct} % full`,
  'rookCeph.capacity.cause': (p) =>
    `${p.free} raw space left. OSDs fill unevenly: Ceph warns per OSD from 85 % (nearfull) and stops writes at 95 % (full). Add disks or delete data.`,
  'rookCeph.operator.title': (p) => `Rook cannot manage Ceph ${p.name}`,
  'rookCeph.operator.cause': 'The Rook operator reports an error reconciling the CephCluster. Its logs say why.',
  'rookCeph.stale.title': (p) => `Status of Ceph ${p.name} is stale`,
  'rookCeph.stale.cause':
    'Rook has not updated the status for more than 15 minutes (it does every minute). Is the operator running, and can it reach the monitors?',
  'rookCeph.stat.clusters': 'Ceph clusters',
  'rookCeph.stat.used': 'Used (raw)',
  'rookCeph.summary.ok': (p) => (p.n === 1 ? 'Ceph healthy' : `${p.n} Ceph clusters healthy`),

  // ---------- ingress controllers (Traefik, ingress-nginx) ----------
  'ingress.errors.title': (p) => `${p.route}: ${p.pct} % server errors`,
  'ingress.errors.counts': (p) => `${p.errors} of ${p.requests} requests in the last 15 minutes ended in a 5xx.`,
  'ingress.code.500': 'Mostly 500: an error in the app itself; its logs show it.',
  'ingress.code.502':
    "Mostly 502: the ingress got no valid answer from the backend, usually because a pod was not reachable just then (restarting, not ready, connection dropped). The app's logs often do not show it.",
  'ingress.code.503': 'Mostly 503: no ready pod behind the service, or the app reports overload itself.',
  'ingress.code.504': 'Mostly 504: the backend did not answer in time, slow requests or an overloaded pod.',
  'ingress.code.other': 'Usually the backend behind it is not ready or crashing.',
  'ingress.backend.none': (p) => `No pod runs behind service ${p.service} right now.`,
  'ingress.backend.restarting': (p) =>
    `The backend restarted ${p.n === 1 ? 'once' : `${p.n} times`} in these 15 minutes (${p.reason}).`,
  'ingress.backend.notReady': (p) => `Only ${p.ready} of ${p.total} pods of the backend are ready.`,
  'ingress.fact.percent': (p) => `${p.n.toLocaleString('en-US')} %`,
  'ingress.fact.seconds': (p) => `${p.n.toLocaleString('en-US')} s`,
  'ingress.fact.ms': (p) => `${p.n.toLocaleString('en-US')} ms`,
  'ingress.backend.healthy':
    "The backend's pods are ready and did not restart: the error more likely comes from the app or what it depends on.",
  'ingress.fact.codes': 'Status codes',
  'ingress.fact.recent': 'Last 5 minutes',
  'ingress.fact.p95': 'Answer time (p95)',
  'ingress.fact.backend': 'Backend',
  'ingress.fact.backendValue': (p) => `${p.name}, ${p.ready}/${p.total} ready`,
  'ingress.fact.restarts': 'Restarts (15 min)',
  'ingress.stat.routes': 'Routes',
  'ingress.stat.busy': 'With traffic (15 min)',
  'ingress.stat.failing': 'With many errors',
  'ingress.stat.errorRates': 'Error rates',
  'ingress.noPrometheus': 'need Prometheus',
  'ingress.summary.noPrometheus': 'Without Prometheus only the pods are checked',
  'ingress.summary.ok': (p) => `${n1(p.n, 'route', 'routes')} without unusual errors`,

  // ---------- policies (Kyverno, Gatekeeper) ----------
  'policy.violations.title': (p) => `Policy ${p.policy}: ${n1(p.n, 'violation', 'violations')}`,
  'policy.errors.title': (p) => `Policy ${p.policy} cannot check (${n1(p.n, 'error', 'errors')})`,
  'policy.violations.fail': (p) => `${n1(p.n, 'resource violates', 'resources violate')} it.`,
  'policy.violations.error': (p) => `For ${n1(p.n, 'resource', 'resources')} the rule could not be evaluated.`,
  'policy.stat.policies': 'Policies',
  'policy.stat.enforced': 'Blocking',
  'policy.stat.violating': 'With violations',
  'policy.summary.violations': (p) => `${n1(p.n, 'policy', 'policies')} with violations`,
  'policy.summary.ok': (p) => `${n1(p.n, 'policy', 'policies')}, no violations`,

  // ---------- Trivy Operator ----------
  'trivy.noCrd': 'Trivy Operator runs, but the VulnerabilityReport resource is missing (CRDs not installed?)',
  'trivy.title': (p) => `${p.name} (${p.namespace}): ${n1(p.n, 'known vulnerability', 'known vulnerabilities')}`,
  'trivy.fixed': (p) =>
    `Fixed in newer package versions: ${p.packages.join(', ')}. Rebuild the image or use a newer one.`,
  'trivy.fixedSome': (p) =>
    `Partly fixed in newer package versions: ${p.packages.join(', ')}; the others have no update yet.`,
  'trivy.scanned': (p) => `Scanned by Trivy Operator ${p.age} ago: ${p.images.join(', ')}.`,
  'trivy.stat.workloads': 'Scanned workloads',
  'trivy.stat.stale': 'Old reports skipped',
  'trivy.stat.unmatched': 'Reports without a workload',
  'trivy.summary.none': (p) => `No known vulnerabilities in ${n1(p.n, 'scanned workload', 'scanned workloads')}`,
  'trivy.summary.affected': (p) => `${n1(p.n, 'workload', 'workloads')} with known vulnerabilities`,
  'kyverno.errors.enforced': (p) =>
    `For ${n1(p.n, 'resource', 'resources')} Kyverno could not evaluate the rule. The policy is set to Enforce: depending on its failurePolicy, what it should block is either not checked or rejected outright.`,
  'kyverno.notReady.title': (p) => `Policy ${p.policy} not ready`,
  'kyverno.notReady.cause':
    'Kyverno reports the policy as not ready although it is set to Enforce: it blocks nothing right now.',
  'gatekeeper.errors.title': (p) => `Constraint ${p.constraint} is not working`,
  'gatekeeper.errors.cause': (p) =>
    `Gatekeeper reports an error for this blocking constraint or its template: ${p.message}`,
  'gatekeeper.violations.deny': 'Found by the audit; Gatekeeper blocks new violations, existing resources stay.',
  'gatekeeper.violations.audit': 'Found by the audit; the constraint only reports (dryrun or warn).',
  'gatekeeper.stat.templates': 'Templates',
  'gatekeeper.stat.constraints': 'Constraints',
  'gatekeeper.stat.violations': 'Violations',

  // ---------- node clocks ----------
  'explain.nodes':
    "Reads each node's state from the Kubernetes API (Ready, pressure conditions, cordoned), memory from metrics-server and the root disk from node-exporter via Prometheus. Memory warns at 90 %, critical at 97 %; disk at 85 % and 95 %. A cordoned node that is rebooting (kured) is only a warning.",
  'explain.nodeClocks':
    "How far each node's clock is off its time source, from node-exporter via Prometheus. Warning above 0.5 s, critical above 5 s; also a warning when the kernel has reported the clock as not synchronised for 5 minutes.",
  'explain.etcd':
    'Checks the etcd pods in kube-system: a member down is a warning, lost quorum is critical. On RKE2 and k3s also the etcd snapshots: none, failed, older than 26 h, or only on the nodes and not in S3.',
  'explain.apiserver':
    'Reads the certificate the API server presents on connect. Expiring within 30 days is a warning, within 7 days critical. The scheduler and the controller manager each renew a lease in kube-system every few seconds; when that stops for 5 minutes and nothing gets done either, it is critical. Also APIs of other components that do not answer for 5 minutes, and namespaces being deleted for more than 15.',
  'explain.kubernetesSupport':
    'Compares your Kubernetes minor version with a built-in table of end-of-support dates from kubernetes.io. A warning from 60 days before the end. With Prometheus also deprecated APIs still in use that the next upgrade removes.',
  'explain.osSupport':
    'Compares the operating system each node reports to the Kubernetes API with a built-in table of support ends from endoflife.date. Warning from 60 days before the end. What counts is the end of free security updates; the agent cannot see whether you have extended support.',
  'explain.pods':
    'From the pods and workloads in the Kubernetes API, no Prometheus needed: containers in CrashLoopBackOff or with an image error (critical), pods Pending for more than 10 minutes, workloads without a ready replica, Jobs that failed, hang or do not start, containers that restart again and again. A crash loop counts until the container keeps running, and new pods get 5 minutes to start. Several pods of one workload are one issue.',
  'explain.pdb':
    'A PodDisruptionBudget that allows zero disruptions while all its pods are healthy: a drain (kured, an upgrade) cannot evict the pod and waits.',
  'explain.hpa':
    "Reads each HorizontalPodAutoscaler's conditions: no metrics for 3 minutes, unable to scale, or running at its maximum.",
  'explain.volumes':
    'PVCs from the Kubernetes API: Lost is critical, Pending for more than 5 minutes a warning. How full they are comes from the kubelet via Prometheus: warning at 85 %, critical at 95 %.',
  'explain.standardAlerts':
    "The generally valid alerts of the community rule sets (etcd, Kubernetes, node-exporter, CoreDNS, Prometheus), with the same queries and thresholds as kube-prometheus-stack, against your Prometheus. The condition must hold for the rule's whole window, so a short spike does not alarm.",
  'explain.security':
    'From the pod specs, with no extra permissions: privileged containers are a warning; host access, root, no memory limit and images without a fixed tag are hints. A hint can be accepted with a reason in an annotation on the workload.',
  'explain.vulnerabilities':
    'Matches the versions of Kubernetes and 19 recognised components against OSV.dev. Critical only for a critical advisory with a fix on a component reachable through an ingress. It does not see your own images; Trivy Operator does.',
  'explain.imageUpdates':
    'Asks the registry for newer tags of recognised components with a plain version tag. Always a hint.',
  'explain.longhorn':
    "Reads Longhorn's own objects: a degraded volume is a warning, a faulted one critical, plus nodes, free space (warning below 15 %, critical below 5 %), the backup target, and the age and failures of backups (from 26 h).",
  'explain.certManager':
    "Reads cert-manager's Certificates: expired is critical, not ready a warning. Expiring within 14 days is a warning, within 3 days critical, once the planned renewal is overdue: then renewal is failing.",
  'explain.argocd':
    'Reads Argo CD\'s Applications: Degraded or Missing and failed syncs are critical; an automated app out of sync is a warning. A manual app with a change waiting is not a problem but "ready to sync".',
  'explain.backupCheck':
    'Checks that a CloudNativePG backup can really be restored: often a look into the object store (are backups there, how old), less often a real restore into a sandbox namespace (does the database start, does it hold tables). Everything is deleted afterwards. A prototype, off by default; set per database.',
  'explain.cnpg':
    "Reads CloudNativePG's Clusters: no ready instance is critical, so is failing WAL archiving (the primary fills its disk otherwise); a last backup older than 26 h is a warning, older than 52 h critical (with a rarer schedule: its interval plus 2 h).",
  'explain.prometheus': 'Scrape targets Prometheus reports as down (up == 0), per job.',
  'explain.alertmanager':
    'Your own alerts from Alertmanager, active and not silenced: severity=critical becomes critical, warning a warning. Silencing in Alertmanager works here too.',
  'explain.grafana': "Asks Grafana's /api/health: a database that is not ok is a warning.",
  'explain.loki': "Asks Loki's /ready: anything but ready is a warning.",
  'explain.kured':
    "A node holding kured's reboot lock for more than 2 hours: no other node reboots, and security updates wait.",
  'explain.systemUpgrade': 'A System Upgrade Controller plan that cannot resolve its version.',
  'explain.velero':
    'The newest backup of each Velero schedule: failed is critical, partially failed or older than 26 h a warning (with a rarer schedule: its interval plus 2 h).',
  'explain.reconciled':
    "Reads the operator's objects (Flux, External Secrets, Infisical): a Ready condition that is False is a warning with the controller's message.",
  'explain.gatus': "Reads Gatus' endpoints: a failed newest result is a warning per Gatus group.",
  'explain.uptimeKuma': 'Reads a published Uptime Kuma status page: monitors that are down right now.',
  'explain.rookCeph':
    "Ceph's own health: HEALTH_WARN is a warning, HEALTH_ERR critical; raw use warns at 75 %, critical at 85 %.",
  'explain.ingress':
    "The share of 5xx answers per route over the last 15 minutes, from your ingress controller's counters in your Prometheus. Only from 200 requests and 10 errors, so a quiet service never alarms; warning above 5 %, critical above 25 %.",
  'explain.policies':
    'Violations of Kyverno or Gatekeeper policies are hints. A warning only when an enforcing policy reports errors or is not ready.',
  'explain.trivy':
    "Reads Trivy Operator's VulnerabilityReports; nothing leaves the cluster. Critical for a critical advisory with a fix on a workload reachable through an ingress.",
  'explain.metricsServer':
    'Health of metrics-server. Without it there are no CPU and memory figures for nodes and pods.',
  'explain.component':
    'For a recognised component without a deep check of its own: whether its workloads are ready and whether pods crash, from the Kubernetes API.',
  'error.logsContextOff': 'Logs around problems are switched off (Helm logs.context or the Logs action).',
  'error.logsBrowseOff': 'Browsing logs is switched off (Helm logs.browse or the Logs action).',
  'dashboards.otherSource': (p) => `Reads from a data source the app cannot show (${p.type}).`,
  'error.dashboardsOff': 'Dashboards are switched off (Helm dashboards.enabled), or no Grafana was found.',
  'error.grafanaDenied':
    'Grafana refuses access. Check the token in the Secret (Helm dashboards.existingSecret): it needs the Viewer role.',
  'error.grafanaFailed': 'Grafana does not answer as expected. Check its address (Helm dashboards.url).',
  'upgrade.release.title': (p) => `Kubernetes ${p.next} is released`,
  'upgrade.release.ok': (p) => `Supported until ${p.eol}.`,
  'upgrade.release.unknown':
    'The built-in table does not know this version yet. Whether it is out is on kubernetes.io/releases.',
  'upgrade.release.bad': (p) => `Kubernetes ${p.next} is already out of support`,
  'upgrade.release.old': (p) =>
    `No updates since ${p.eol}. Plan the next step to ${p.after} right away: Kubernetes goes one minor at a time.`,
  'upgrade.components.title': (p) => `Components support ${p.next}`,
  'upgrade.components.bad': (p) => `Components do not support ${p.next}`,
  'upgrade.components.no': (p) =>
    `${p.n} ${p.n === 1 ? 'component does' : 'components do'} not list this version as supported: update ${p.n === 1 ? 'it' : 'them'} first, then Kubernetes.`,
  'upgrade.components.partly': (p) =>
    [
      p.tested > 0 ? `${p.tested} only tested, not officially supported` : null,
      p.unknown > 0 ? `${p.unknown} without a statement for this version, check their docs` : null,
    ]
      .filter(Boolean)
      .join('; ') + '.',
  'upgrade.components.ok': (p) =>
    `${p.n === 1 ? 'The recognised component supports' : `All ${p.n} recognised components support`} this version, as their projects publish it.`,
  'upgrade.apis.unknownTitle': 'Removed APIs: not checkable',
  'upgrade.apis.noProm':
    'Without Prometheus, Kubernanny cannot see which APIs are requested. Check your manifests, e.g. with pluto.',
  'upgrade.apis.bad': 'Removed APIs in use',
  'upgrade.skew.bad': 'Nodes on different versions',
  'upgrade.pdb.bad': 'A disruption budget blocks the drain',
  'upgrade.local.bad': 'Data on one node only',
  'upgrade.single.bad': 'Workloads go down briefly during the drain',
  'upgrade.capacity.bad': 'Not enough room to move',
  'upgrade.storage.title': 'Storage healthy, with room for replicas',
  'upgrade.storage.bad': 'Storage not ready for a drain',
  'upgrade.storage.ok': 'No Longhorn or Ceph problem: replicas can move during the drain.',
  'upgrade.storage.found': (p) =>
    `${p.n} ${p.n === 1 ? 'problem' : 'problems'} with replicated storage: a drain moves replicas, which needs healthy volumes and free space.`,
  'upgrade.etcd.bad': 'etcd has problems',
  'upgrade.backups.bad': 'Backups overdue',
  'upgrade.calm.bad': 'Critical problems open',
  'upgrade.apis.title': 'No removed APIs in use',
  'upgrade.apis.ok': 'Prometheus reports no requests to APIs this version removes.',
  'upgrade.skew.title': 'Every node on the same version',
  'upgrade.skew.ok': 'No node is behind.',
  'upgrade.skew.behind': (p) =>
    `${p.n} ${p.n === 1 ? 'node still runs' : 'nodes still run'} an older version. Align them first: Kubernetes goes one minor at a time.`,
  'upgrade.pdb.title': 'No disruption budget blocks the drain',
  'upgrade.pdb.ok': 'Every node can be drained.',
  'upgrade.pdb.blocking': (p) =>
    `${p.n} ${p.n === 1 ? 'budget allows' : 'budgets allow'} no disruption: the drain waits until it gives up.`,
  'upgrade.local.title': 'No data on one node only',
  'upgrade.local.ok': 'No volume on node-local storage without a replica.',
  'upgrade.local.found': (p) =>
    `${p.n} ${p.n === 1 ? 'volume lives' : 'volumes live'} on one node only: while it restarts, ${p.n === 1 ? 'it is' : 'they are'} unreachable.`,
  'upgrade.single.title': 'Workloads survive a drain',
  'upgrade.single.ok': 'Everything runs on more than one node.',
  'upgrade.single.found': (p) =>
    `${p.n} ${p.n === 1 ? 'workload has' : 'workloads have'} every pod on one node: short outages while it drains.`,
  'upgrade.capacity.title': 'Room to move',
  'upgrade.capacity.ok': "Each node's pods fit on the others.",
  'upgrade.capacity.tight': "The other nodes lack the memory for one node's requested pods.",
  'upgrade.etcd.title': 'etcd healthy, with a fresh snapshot',
  'upgrade.etcd.ok': 'Every member ready, the last snapshot recent.',
  'upgrade.backups.title': 'Backups current',
  'upgrade.backups.ok': 'No backup overdue.',
  'upgrade.backups.old': (p) => `${p.n} ${p.n === 1 ? 'backup is' : 'backups are'} overdue or failed.`,
  'upgrade.calm.title': 'No critical problems open',
  'upgrade.calm.ok': 'The cluster is healthy right now.',
  'upgrade.calm.broken': (p) =>
    `${p.n} critical ${p.n === 1 ? 'problem is' : 'problems are'} open. Fix first, then upgrade.`,
  'rightsizing.memNone': 'No memory requested: the scheduler does not know how much the pod needs.',
  'rightsizing.memHigh': (p) =>
    `Never used more than ${p.pct} % of the request in 7 days: the rest is missing for other pods.`,
  'rightsizing.memLimit': (p) => `Peak at ${p.pct} % of the limit: the next spike can end in an OOMKill.`,
  'rightsizing.cpuNone': 'No CPU requested: under load the pod gets what is left.',
  'rightsizing.cpuHigh': (p) => `Below ${p.p95} 95 % of the time: the request is more than three times that.`,
  'module.backupCheck.name': 'Backup check',
  'module.backupCheck.description':
    'Checks that CloudNativePG backups really restore: reads the backup catalog in the object store and restores the database into a namespace of its own on a schedule (prototype, switched on in Helm).',
  'backupCheck.catalog.title': (p) => `Backup catalog of ${p.cluster} not in order`,
  'backupCheck.restore.failed': (p) => `Backup of ${p.cluster} does not restore`,
  'backupCheck.restore.skipped': (p) => `Restore of ${p.cluster} skipped`,
  'backupCheck.restore.refused': (p) => `Restore of ${p.cluster} not possible`,
  'backupCheck.restore.leftovers': (p) => `Restore check of ${p.cluster} left something behind`,
  'backupCheck.restore.old': (p) => `Last successful restore of ${p.cluster} ${p.age} ago`,
  'backupCheck.restore.oldCause': (p) =>
    `It should run every ${p.hours} h. Check the time window, the size limit and the agent's log.`,
  'backupCheck.restore.ok': (p) => `Backup of ${p.cluster} restored ${p.age} ago (${p.minutes} min)`,
  'backupCheck.restore.okCause': (p) => `The database started and had ${p.tables} tables. Everything cleaned up again.`,
  'backupCheck.cause': (p) => p.error,
  'backupCheck.never': 'never',
  'backupCheck.notConfigured': 'not set up',
  'backupCheck.summary.notConfigured': 'Switch it on in Helm with backupCheck.enabled and targets.',
  'backupCheck.summary.ok': (p) =>
    p.n === 0 ? 'No restore has run yet.' : `${p.n} ${p.n === 1 ? 'database' : 'databases'} restored successfully.`,
  'backupCheck.stat.state': 'State',
  'backupCheck.stat.targets': 'Databases',
  'backupCheck.stat.restored': 'Restored',
  'backupCheck.details.title': 'Databases',
  'backupCheck.details.restored': (p) => `Restored ${p.when}, ${p.minutes} min, ${p.tables} tables`,
  'backupCheck.details.notRestored': 'No successful restore yet',
  'backupCheck.details.newest': (p) => `Newest backup ${p.age} ago, ${p.count} in the store`,
  'backupCheck.details.noCatalog': 'Catalog not read yet',
  'backupCheck.details.freshness': (p) => `Newest data ${p.age} ago`,
  'module.nodeClocks.name': 'Node clocks',
  'module.nodeClocks.description':
    "Checks how far each node's clock is off its time source (node-exporter via Prometheus).",
  'nodeClocks.skew.title': (p) => `Clock of ${p.node} is ${p.seconds.toLocaleString('en-US')} s off`,
  'nodeClocks.skew.cause':
    'Clocks that disagree upset etcd (it warns from 1 s between members), TLS (new certificates are not valid yet) and tokens (the API server allows one minute). Is chrony or systemd-timesyncd running on the node, and can it reach its NTP server?',
  'nodeClocks.unsynced.title': (p) => `Clock of ${p.node} not synchronised`,
  'nodeClocks.unsynced.cause':
    'The kernel reports the clock as not synchronised, and its possible error has grown to 16 s. Is chrony or systemd-timesyncd running, and can it reach its NTP server?',
  'nodeClocks.stat.source': 'Measurement',
  'nodeClocks.stat.measured': 'Measured',
  'nodeClocks.stat.worst': 'Largest offset',
  'nodeClocks.stat.synced': 'Synchronised',
  'nodeClocks.stat.estimatedError': 'Estimated error',
  'nodeClocks.needsPrometheus': 'needs Prometheus',
  'nodeClocks.noMetrics': 'no time metrics from node-exporter',
  'nodeClocks.summary.noPrometheus': 'Cannot be measured without Prometheus',
  'nodeClocks.summary.noMetrics': 'node-exporter reports no time metrics',
  'nodeClocks.summary.ok': (p) => `${n1(p.n, 'clock', 'clocks')} accurate`,
  'nodeClocks.summary.synced': (p) => `${n1(p.n, 'clock', 'clocks')} synchronised`,

  // ---------- newer images ----------
  'module.imageUpdates.name': 'Newer versions',
  'module.imageUpdates.description':
    'Asks the registries of recognised components for newer versions (patch, minor, major), as hints.',
  'imageUpdates.privacy': (p) => `Sends image names (no tags, no cluster data) to their registry: ${p.hosts}.`,
  'imageUpdates.unreachable': 'No registry reachable',
  'imageUpdates.title': (p) => `${p.name} ${p.version}: newer version available`,
  'imageUpdates.patch': (p) => `Patch: ${p.version}.`,
  'imageUpdates.minor': (p) => `Minor: ${p.version}.`,
  'imageUpdates.major': (p) => `Major: ${p.version}.`,
  'imageUpdates.releaseNotes': 'Read the release notes before updating.',
  'imageUpdates.releaseNotesMajor':
    'Read the release notes before updating: a new major version may change configuration or APIs.',
  'imageUpdates.stat.checked': 'Checked',
  'imageUpdates.stat.newer': 'With a newer version',
  'imageUpdates.stat.skipped': 'Not checkable (tag, registry)',
  'imageUpdates.stat.failed': 'Registry unreachable',
  'imageUpdates.summary.newer': (p) => `${n1(p.n, 'component', 'components')} with a newer version`,
  'imageUpdates.summary.none': (p) => `${n1(p.n, 'component', 'components')} up to date`,

  // ---------- backups view ----------
  'backups.note.none': 'No successful backup yet',
  'backups.note.overdue': (p) => `Older than ${p.hours} h`,
  'backups.note.archiving': 'WAL archiving is failing',
  'backups.note.onlyLocal': 'Only on the nodes, no copy in S3',
  'backups.note.lastFailed': 'The last run failed',
  'backups.note.targetUnreachable': 'Backup target unreachable',
  'backups.note.detached': 'Not attached, not backed up automatically',

  'banner.ready': (p) => `Kubernanny for ${p.cluster} is ready.`,
  'banner.scan': "With the app: scan this code with your phone's camera.",
  'banner.image': (p) => `QR as an image (if the code above does not scan in your log viewer): ${p.link}`,
  'banner.link': (p) => `Or open the link: ${p.link}`,
  'banner.web': (p) => `In the browser: ${p.link}`,
  'banner.noIngress': (p) => `Without an ingress: ${p.command}`,
  'banner.thenLocalhost': 'and then use http://localhost:8080.',
  'banner.code': (p) => `Pairing code: ${p.code} (single use, valid for 60 minutes).`,
  'banner.key': (p) => `Agent key: ${p.fingerprint} (the app shows it while pairing).`,
  'banner.expired': (p) => `Expired? New code: ${p.command}`,
  'cli.device': (p) => `${p.id}  ${p.name}  paired ${p.paired}  last seen ${p.seen}`,
  'cli.noDevices': 'No devices paired.',
  'cli.revoked': 'Device removed.',
  'cli.failed': (p) => `Error ${p.status}: ${p.body}`,
  'cli.usage': 'Commands: pair | devices | revoke <id>',
  'cli.unreachable': (p) => `Agent not reachable at ${p.socket}: ${p.message}`,

  // ---------- module sheets: the objects of a module (modules/details.ts) ----------
  'detail.ready': 'ready',
  'detail.notReady': 'not ready',
  'detail.unknown': 'unknown',
  'detail.backupAgo': (p) => `Backup ${p.age} ago`,
  'detail.noBackup': 'No backup',
  'detail.reconciled': (p) => `reconciled ${p.age} ago`,
  'detail.col.node': 'Node',
  'detail.col.free': 'Free',
  'detail.col.scheduled': 'Scheduled',
  'detail.col.job': 'Job',
  'detail.col.up': 'Up',
  'detail.col.down': 'Down',
  'detail.cnpg.clusters': 'Database clusters',
  'detail.cnpg.primary': (p) => `Primary ${p.pod}`,
  'detail.cnpg.walOk': 'WAL archiving works',
  'detail.cnpg.walFailing': 'WAL archiving fails',
  'detail.longhorn.volumes': 'Volumes',
  'detail.longhorn.nodes': 'Longhorn nodes',
  'detail.longhorn.attachedTo': (p) => `attached to ${p.node}`,
  'detail.longhorn.attached': 'attached',
  'detail.longhorn.detached': 'detached',
  'detail.longhorn.healthy': 'healthy',
  'detail.longhorn.degraded': 'degraded',
  'detail.longhorn.faulted': 'faulted',
  'detail.longhorn.replicas': (p) => n1(p.n, 'replica', 'replicas'),
  'detail.argocd.apps': 'Apps',
  'detail.argocd.into': (p) => `into ${p.namespace}`,
  'detail.argocd.auto': 'syncs itself',
  'detail.argocd.manual': 'manual',
  'detail.cert.certificates': 'Certificates',
  'detail.cert.issuers': 'Issuers',
  'detail.cert.hosts': (p) => `${p.host} and ${p.n} more`,
  'detail.cert.left': (p) => `in ${p.age}`,
  'detail.cert.expired': 'expired',
  'detail.prometheus.targets': 'Targets per job',
  'detail.ingress.routes': 'Routes',
  'detail.ingress.requests': (p) => `${p.n.toLocaleString('en-US', { maximumFractionDigits: 2 })} requests/s`,
  'detail.ingress.errors': (p) => `${p.pct.toLocaleString('en-US')}% errors`,
  'detail.kured.waiting': 'Waiting for a reboot',
  'detail.kured.rebooting': 'rebooting now',
  'detail.kured.required': 'reboot required',
  'detail.upgrade.plans': 'Upgrade plans',
  'detail.upgrade.applying': (p) => `in progress: ${p.nodes}`,
  'detail.upgrade.done': 'done',
  'detail.velero.schedules': 'Schedules',
  'detail.etcd.members': 'Members',
  'detail.lookup': 'Lookup',
  'detail.cores': (p) =>
    `${(p.milli / 1000).toLocaleString('en-US', { minimumFractionDigits: p.milli % 1000 ? 2 : 0, maximumFractionDigits: 2 })} ${p.milli === 1000 ? 'core' : 'cores'}`,
  'detail.cpuMem': (p) => `${p.cpu}, ${p.mem}`,
  'detail.volumes': 'Volumes',
  'detail.pod.where': (p) => `on ${p.node}, ${p.namespace}`,
  'detail.pod.restarts': (p) => n1(p.n, 'restart', 'restarts'),
  'detail.pod.oomLimit': (p) => `OOMKilled at its limit of ${p.limit}${p.when ? `, ${p.when}` : ''}`,
  'detail.pod.oom': (p) => `OOMKilled without a limit${p.when ? `, ${p.when}` : ''}`,
  'detail.pod.lastExit': (p) => `last ${p.reason} (exit ${p.code})${p.when ? `, ${p.when}` : ''}`,
  'detail.res.requests': (p) => `requests ${p.cpu}, ${p.mem}`,
  'detail.res.limits': (p) =>
    [p.cpu ? `CPU limit ${p.cpu}` : 'no CPU limit', p.mem ? `RAM limit ${p.mem}` : 'no RAM limit'].join(', '),
  'detail.res.noLimits': 'no limit',
  'detail.volume.fill': (p) => `${p.pct}% used`,
  'detail.cnpg.postgres': (p) => `PostgreSQL ${p.version}`,
  'detail.cnpg.storage': (p) => `${p.size} storage`,
  'detail.cnpg.scheduled': 'Scheduled backups',
  'detail.cnpg.lastRun': (p) => `last ${p.age} ago`,
  'detail.cnpg.forCluster': (p) => `for ${p.cluster}`,
  'detail.cnpg.hibernated': 'hibernated',
  'detail.cnpg.suspended': 'suspended',
  'detail.longhorn.replicasOn': (p) => `${p.n}/${p.total} replicas on ${p.nodes}`,
  'detail.argocd.lastSync': (p) => `sync ${p.phase} ${p.age} ago`,
  'detail.cert.issuer': (p) => `by ${p.issuer}`,
  'detail.cert.renews': (p) => `renews in ${p.age}`,
  'detail.cert.renewalOverdue': (p) => `renewal due for ${p.age}`,
  'detail.cert.challenges': 'Open ACME challenges',
  'prometheus.stat.tsdb': 'TSDB on disk',
  'prometheus.fact.retention': 'Retention',
  'prometheus.fact.ruleFailures': 'Failed rule evaluations (1 h)',
  'prometheus.fact.days': (p) => n1(p.n, 'day', 'days'),
  'prometheus.detail.down': 'Targets down',
  'prometheus.detail.storage': 'Storage and rules',
  'detail.node.title': 'Nodes',
  'detail.node.conditionSince': (p) => `${p.type} for ${p.age}`,
  'detail.node.use': (p) => `CPU ${p.cpu}%, RAM ${p.mem}%`,
  'detail.node.pods': (p) => `${p.n} of ${p.capacity} pods`,
  'detail.node.disk': (p) => `disk ${p.pct}%`,
  'detail.node.cordoned': 'cordoned',
  'detail.etcd.leader': 'leader',
  'detail.etcd.db': (p) => `database ${p.size}`,
  'detail.etcd.fsync': (p) => `WAL fsync p99 ${p.ms} ms`,
  'loki.stat.ingestion': 'Ingestion',
  'loki.perSecond': (p) => `${p.size}/s`,
  'loki.stat.errors': 'Server errors per minute',
  'detail.alertmanager.firing': 'Firing alerts',
  'detail.alertmanager.silences': 'Silences',
  'detail.alertmanager.until': (p) => `ends in ${p.age}`,
  'detail.alertmanager.by': (p) => `by ${p.by}`,
  'stat.podsReady': 'Pods ready',
  'fmt.number': (p) => p.n.toLocaleString('en-US', { maximumFractionDigits: 3 }),
  'fmt.unit': (p) => `${p.n.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${p.unit}`,
  'state.argoHealth': (p) =>
    ({
      Healthy: 'healthy',
      Progressing: 'progressing',
      Degraded: 'degraded',
      Missing: 'missing',
      Suspended: 'suspended',
      Unknown: 'unknown',
    })[p.s] ?? p.s,
  'state.argoSync': (p) => ({ Synced: 'synced', OutOfSync: 'out of sync', Unknown: 'unknown' })[p.s] ?? p.s,
  'state.veleroPhase': (p) =>
    ({
      Completed: 'completed',
      Failed: 'failed',
      PartiallyFailed: 'partially failed',
      InProgress: 'in progress',
      New: 'new',
      FailedValidation: 'invalid',
      Deleting: 'deleting',
    })[p.s] ?? p.s,
  'state.cnpgPhase': (p) =>
    ({
      'Cluster in healthy state': 'healthy',
      'Waiting for the instances to become active': 'waiting for the instances',
      'Setting up primary': 'setting up the primary',
      'Creating a new replica': 'creating a replica',
      'Failing over': 'failing over',
      'Switchover in progress': 'switchover in progress',
      'Upgrading cluster': 'upgrading',
      'Cluster cannot be reconciled': 'cannot be reconciled',
    })[p.s] ?? p.s,
  'state.severity': (p) => ({ critical: 'critical', warning: 'warning', info: 'info', none: 'none' })[p.s] ?? p.s,
  'detail.alertmanager.count': (p) => `${p.n} × ${p.severity}`,
  'module.summary.more': (p) => `${p.first} (+${p.n} more)`,
  'cron.daily': (p) => `daily at ${p.time}`,
  'cron.weekly': (p) => `every ${p.day} at ${p.time}`,
  'cron.hourly': (p) => `hourly at minute ${p.minute}`,
  'cron.day': (p) =>
    ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][p.d] ?? String(p.d),
  'detail.runtime': 'Runtime',
  'detail.velero.ran': (p) => `ran ${p.age} ago`,
  'detail.velero.lastSuccess': (p) => `last success ${p.age} ago`,
  'timing.title': 'Last check',
  'timing.ms': (p) => `${p.n.toLocaleString('en-US')} ms`,
  'timing.inventory': 'Reading the cluster',
  'timing.components': 'Components (in parallel)',
  'timing.core': 'Kubernetes checks (after them, in parallel)',
  'timing.prometheus': 'Prometheus',
  'timing.prometheusSub': (p) => `${p.n} queries, ${p.sum} together, the longest ${p.slowest}, at most 8 at a time`,
  'timing.queries': (p) => n1(p.n, 'query', 'queries'),
  'timing.total': 'Total',
  'timing.slowestModules': 'Slowest modules',
  'timing.slowestQueries': 'Slowest Prometheus queries',
  'stat.rebootPending': 'Waiting for reboot',
  'stat.plans': 'Plans',
  'stat.nodesUpgrading': 'Nodes upgrading',
  'stat.schedules': 'Schedules',

  ...componentsEn,
  ...standardAlertsEn,
} satisfies Messages;
