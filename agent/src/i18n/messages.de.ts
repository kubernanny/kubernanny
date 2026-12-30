/**
 * German texts. This catalog is the reference: its keys and parameter types
 * define `Messages`, and every other language must match it (a missing key or
 * a different parameter is a compile error in that catalog).
 *
 * An entry is a string, or a function of named parameters for plural forms
 * and inserted values. Parameters arrive rendered (a nested Text is already a
 * string in this language). No em or en dashes.
 */
import { componentsDe } from './components.de';
import { standardAlertsDe } from './standard-alerts.de';

const n1 = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const workloads = (n: number) => (n === 1 ? '1 Workload' : `${n} Workloads`);
/** 2026-06-28 as 28.06.2026. */
const deDate = (iso: string) => String(iso).split('-').reverse().join('.');

export const de = {
  raw: (p: { text: string }) => p.text,
  /** Sentences joined by a space (cause texts built from optional parts). */
  'common.sentences': (p: { parts: string[] }) => p.parts.join(' '),
  'common.ago': (p: { age: string }) => `vor ${p.age}`,
  'common.ofTotal': (p: { part: string; total: string }) => `${p.part} von ${p.total}`,
  'common.number': (p: { n: number }) => p.n.toLocaleString('de-DE'),
  'module.moreIssues.title': (p: { n: number }) => `${p.n} weitere Meldungen`,
  'module.moreIssues.cause':
    'Dieses Modul meldet mehr, als die App zeigt. Die vollständige Liste steht im Werkzeug selbst.',
  'common.yes': 'ja',

  'age.minutes': (p: { n: number }) => `${p.n} min`,
  'age.hours': (p: { n: number }) => `${p.n} h`,
  'age.days': (p: { n: number }) => `${p.n} Tagen`,

  // ---------- stat labels shared by several modules ----------
  'stat.version': 'Version',
  'stat.ready': 'Bereit',
  'stat.cpu': 'CPU',
  'stat.ram': 'RAM',
  'stat.backups': 'Backups',
  'stat.lastBackup': 'Letztes Backup',
  'stat.database': 'Datenbank',
  'stat.workloads': 'Workloads',

  // ---------- run loop, workload health ----------
  'module.checkFailed': 'Prüfung fehlgeschlagen',
  'error.agentHandover': 'Der Agent wird gerade aktualisiert. Gleich noch einmal versuchen.',
  'module.staleRead': (p: { kinds: string }) =>
    `Konnte ${p.kinds} nicht lesen. Gezeigt wird der letzte bekannte Stand.`,
  'workloadHealth.scheduled': 'Läuft nach Zeitplan',
  'workloadHealth.none': 'Keine Pods geplant',
  'workloadHealth.ready': (p: { n: number }) => n1(p.n, 'Pod', 'Pods') + ' bereit',
  'workloadHealth.partial': (p: { ready: number; total: number }) => `${p.ready} von ${p.total} Pods bereit`,

  // ---------- nodes ----------
  'module.nodes.name': 'Nodes',
  'module.nodes.description': 'Erreichbarkeit, Druck und Auslastung der Maschinen.',
  'nodes.notReady.title': (p: { node: string }) => `Node ${p.node} NotReady`,
  'nodes.notReady.cordoned': (p: { message?: string }) =>
    `Der Node ist cordoned, vermutlich ein geplanter Neustart (kured). ${p.message ?? ''}`.trim(),
  'nodes.notReady.silent': 'Der Kubelet meldet sich nicht mehr beim API-Server.',
  'nodes.pressure.title': (p: { node: string; type: string }) => `Node ${p.node}: ${p.type}`,
  'nodes.pressure.cause': (p: { type: string }) => `Der Kubelet meldet ${p.type}.`,
  'nodes.cordoned.title': (p: { node: string; age: string }) => `Node ${p.node} seit ${p.age} cordoned`,
  'nodes.cordoned.cause':
    'Er ist bereit, nimmt aber keine neuen Pods an. Kein Neustart durch kured und kein Drain läuft: vermutlich nach einer Wartung vergessen.',
  'nodes.memory.title': (p: { node: string; pct: number }) => `Node ${p.node}: RAM zu ${p.pct} % belegt`,
  'nodes.memory.cause': (p: { used: string; total: string }) =>
    `${p.used} von ${p.total}. Darüber beginnt der Kubelet, Pods zu verdrängen.`,
  'nodes.disk.title': (p: { node: string; pct: number }) => `Node ${p.node}: Platte zu ${p.pct} % voll`,
  'nodes.disk.cause': 'Ab 85 % räumt der Kubelet Images ab, ab 90 % setzt er DiskPressure und verdrängt Pods.',
  'nodes.stat.cores': 'Kerne',
  'nodes.stat.memory': 'Speicher',
  'nodes.summary.notReady': (p: { n: number }) => `${p.n} Node${p.n > 1 ? 's' : ''} nicht bereit`,
  'nodes.summary.ready': (p: { n: number }) => `${p.n} Nodes bereit`,

  // ---------- etcd ----------
  'module.etcd.name': 'etcd',
  'module.etcd.description': 'Der Speicher des API-Servers. Ohne Quorum steht der Cluster.',
  'etcd.noQuorum.title': (p: { ready: number; total: number }) => `etcd ohne Quorum (${p.ready}/${p.total})`,
  'etcd.noQuorum.cause': (p: { ready: number; total: number; quorum: number; names: string }) =>
    `Nur ${p.ready} von ${p.total} Mitgliedern bereit, ${p.quorum} wären nötig. Der API-Server nimmt keine Änderungen mehr an. Betroffen: ${p.names}.`,
  'etcd.memberDown.title': (p: { ready: number; total: number }) => `etcd-Mitglied ausgefallen (${p.ready}/${p.total})`,
  'etcd.memberDown.cause': (p: { names: string; spare: number }) =>
    `Nicht bereit: ${p.names}. Noch ${p.spare} Ausfall bis zum Quorum-Verlust${p.spare === 0 ? ', also keiner mehr' : ''}.`,
  'etcd.stat.membersReady': 'Mitglieder bereit',
  'etcd.stat.walFsync': 'WAL fsync p99',
  'etcd.stat.leaderChanges': 'Leaderwechsel 1 h',
  'etcd.stat.lastSnapshot': 'Letzter Snapshot',
  'etcd.summary.none': 'Keine etcd-Pods sichtbar (extern oder kine)',
  'etcd.summary.ok': (p: { n: number }) => `${p.n} Mitglieder, Quorum steht`,
  'etcdSnapshots.none.title': 'Keine etcd-Snapshots',
  'etcdSnapshots.none.cause':
    'Der Cluster kennt keinen einzigen etcd-Snapshot. Ohne ihn lässt sich der Cluster nach einem Datenverlust nicht wiederherstellen (etcd-snapshot-schedule-cron prüfen).',
  'etcdSnapshots.failed.title': 'Letzter etcd-Snapshot fehlgeschlagen',
  'etcdSnapshots.failed.cause': (p: { node?: string; location: string; message?: string }) =>
    `${p.node ?? ''} ${p.location}: ${p.message ?? 'Fehler'}`.trim(),
  'etcdSnapshots.local': '(lokal)',
  'etcdSnapshots.onlyLocal.title': 'etcd-Snapshots liegen nur auf den Nodes',
  'etcdSnapshots.onlyLocal.cause':
    'Kein Snapshot liegt in S3. Gehen die Nodes verloren, sind die Snapshots mit weg, und der Cluster lässt sich nicht wiederherstellen. In der Konfiguration von RKE2 oder k3s etcd-s3 einrichten. Kopien, die du selbst woandershin legst, sieht Kubernanny nicht.',
  'etcdSnapshots.onlyLocal.failedUpload': (p: { message?: string }) =>
    `Kein Snapshot liegt brauchbar in S3, das Hochladen schlägt fehl: ${p.message ?? 'Fehler'}. Gehen die Nodes verloren, sind die Snapshots mit weg.`,
  'etcdSnapshots.age.title': (p: { age: string }) => `Letzter gültiger etcd-Snapshot vor ${p.age}`,
  'etcdSnapshots.noValid.title': 'Kein gültiger etcd-Snapshot',
  'etcdSnapshots.age.cause':
    'Ohne frischen Snapshot geht bei einem etcd-Verlust alles seit dem letzten verloren: alle Ressourcen, die seitdem angelegt oder geändert wurden.',

  // ---------- API server ----------
  'module.apiserver.name': 'API-Server',
  'module.apiserver.description':
    'Zertifikat des API-Servers, Scheduler und Controller-Manager, fremde APIs und Namespaces, die beim Löschen hängen.',
  'apiserver.cert.expired': 'Zertifikat des API-Servers abgelaufen',
  'apiserver.cert.expiring': (p: { age: string }) => `Zertifikat des API-Servers läuft in ${p.age} ab`,
  'apiserver.cert.cause':
    'Danach erreicht nichts mehr den API-Server: kubectl, Controller, Kubelets. RKE2 und k3s erneuern es beim Neustart, wenn es in weniger als 90 Tagen abläuft (rke2 certificate rotate).',
  'apiserver.stat.controlPlane': 'Scheduler und Controller',
  'apiserver.stat.certValidUntil': 'Zertifikat gültig bis',
  'apiserver.summary.cert': (p: { age: string }) => `Zertifikat noch ${p.age} gültig`,
  'apiserver.summary.reachable': 'Erreichbar',

  // ---------- control plane, addresses, silent failures ----------
  'pods.restarts.title': (p: { workload: string; n: number; age: string }) =>
    `${p.workload}: ${p.n} Neustarts in ${p.age}`,
  'pods.restarts.cause': (p: { container: string; ago: string; reason: string; exitCode: number }) =>
    `Container ${p.container} läuft jedes Mal eine Weile und stirbt dann, zuletzt vor ${p.ago} (${p.reason}, Code ${p.exitCode}).${p.reason === 'OOMKilled' ? ' Er braucht mehr Speicher, als sein Limit erlaubt, oder verliert welchen.' : ' Das Log des letzten Laufs zeigt, warum.'}`,
  'workloads.notCreated': (p: { message: string }) => `Kubernetes darf die Pods nicht anlegen: ${p.message}`,
  'workloads.notScheduled': (p: { message: string }) => `Kein Node nimmt den Pod: ${p.message}`,
  'workloads.podWaits': (p: { pod: string; message: string }) => `${p.pod}: ${p.message}`,
  'workloads.nodeNotReady': (p: { pod: string; node: string }) =>
    `${p.pod} liegt auf Node ${p.node}, und der ist nicht bereit.`,
  'workloads.initRuns': (p: { container: string; age: string }) =>
    `Init-Container ${p.container} läuft seit ${p.age}, erst danach starten die eigentlichen Container.`,
  'workloads.dns.title': 'Cluster-DNS läuft nicht',
  'workloads.dns.cause': (p: { service: string }) =>
    `Hinter ${p.service} steht kein einziger Pod. Kein Pod kann mehr Namen auflösen, weder im Cluster noch im Internet. Prüfe, ob CoreDNS auf 0 skaliert oder gelöscht wurde.`,
  'jobs.blocked.title': (p: { cron: string; age: string }) => `CronJob ${p.cron}: ein Lauf hängt seit ${p.age}`,
  'jobs.blocked.cause': (p: { job: string }) =>
    `${p.job} endet nicht. Wegen concurrencyPolicy: Forbid fällt solange jeder weitere Lauf aus. activeDeadlineSeconds im Job bricht so einen Lauf künftig von selbst ab.`,
  'jobs.piling.title': (p: { cron: string; n: number }) => `CronJob ${p.cron}: ${p.n} Läufe gleichzeitig`,
  'jobs.piling.cause': (p: { job: string; age: string }) =>
    `Die Läufe enden nicht und stapeln sich, der älteste (${p.job}) seit ${p.age}. concurrencyPolicy: Forbid verhindert das Stapeln, activeDeadlineSeconds bricht hängende Läufe ab.`,
  'jobs.late.title': (p: { cron: string }) => `CronJob ${p.cron} startet nicht mehr`,
  'jobs.late.cause': (p: { age: string; schedule: string }) =>
    `Der letzte Lauf begann vor ${p.age}, nach dem Zeitplan (${p.schedule}) hätte längst ein neuer beginnen müssen. Meist steht der kube-controller-manager, oder der CronJob darf keine Jobs anlegen (Quota, Webhook).`,
  'jobs.late.never': (p: { age: string; schedule: string }) =>
    `Seit ${p.age} angelegt und noch nie gelaufen, obwohl der Zeitplan (${p.schedule}) einen Lauf vorsah. Meist steht der kube-controller-manager, oder der CronJob darf keine Jobs anlegen (Quota, Webhook).`,
  'controlPlane.stopped.title': (p: { name: string; age: string }) => `${p.name} meldet sich seit ${p.age} nicht`,
  'controlPlane.scheduler.cause':
    'Neue Pods bekommen keinen Node und bleiben Pending, auch der Ersatz für abgestürzte oder verdrängte. Was schon läuft, läuft weiter. Prüfe den Pod kube-scheduler auf den Control-Plane-Nodes (bei k3s den Dienst k3s).',
  'controlPlane.controllerManager.cause':
    'Der Cluster heilt sich nicht mehr: Ausgefallene Pods werden nicht ersetzt, Rollouts und CronJobs bleiben stehen, und ein ausgefallener Node fällt nicht auf. Andere Prüfungen können solange veraltete Zustände zeigen. Prüfe den Pod kube-controller-manager auf den Control-Plane-Nodes (bei k3s den Dienst k3s).',
  'apiserver.api.title': (p: { api: string }) => `API ${p.api} antwortet nicht`,
  'apiserver.api.cause': (p: { api: string }) =>
    `Eine andere Komponente liefert diese API, und die ist nicht erreichbar. Solange lassen sich Namespaces nicht löschen, und kubectl wird langsam. Ist sie deinstalliert, entferne den Rest: kubectl delete apiservice ${p.api}`,
  'namespaces.terminating.title': (p: { namespace: string; age: string }) =>
    `Namespace ${p.namespace} wird seit ${p.age} gelöscht`,
  'namespaces.terminating.cause': (p: { message?: string }) =>
    `Das Löschen hängt. ${p.message ?? 'Kubernetes nennt keinen Grund.'} Meist fehlt der Controller, der einen Finalizer entfernen müsste, weil er zuerst deinstalliert wurde.`,
  'module.routes.name': 'Adressen',
  'module.routes.description':
    'Ob jede Adresse (Ingress, HTTPRoute, IngressRoute) ein Ziel hat, und wie lange ihre Zertifikate noch gelten.',
  'routes.title': (p: { route: string }) => `${p.route} führt ins Leere`,
  'routes.noService': (p: { service: string }) =>
    `Der Service ${p.service}, an den die Adresse weiterleitet, existiert nicht. Besucher sehen einen Fehler.`,
  'routes.noPort': (p: { service: string; port: string; ports: string }) =>
    `Der Service ${p.service} hat keinen Port ${p.port} (er hat: ${p.ports}). Besucher sehen einen Fehler.`,
  'routes.noPods': (p: { service: string; selector: string }) =>
    `Der Service ${p.service} findet keine Pods: Kein Workload im Namespace trägt die Labels seines selectors (${p.selector}).`,
  'routes.certificate.expired': (p: { age: string; secret: string }) =>
    `Seit ${p.age} abgelaufen, Browser warnen vor der Seite. Das Zertifikat liegt im Secret ${p.secret}.`,
  'routes.certificate.expiring': (p: { secret: string }) =>
    `Der Ingress-Controller liefert es so aus, eine Erneuerung ist nicht angekommen. Das Zertifikat liegt im Secret ${p.secret}.`,
  'routes.stat.routes': 'Adressen',
  'routes.stat.certificates': 'Zertifikate geprüft',
  'routes.summary.ok': (p: { n: number }) => `${n1(p.n, 'Ziel', 'Ziele')} erreichbar`,
  'routes.summary.problems': (p: { n: number }) => `${n1(p.n, 'Problem', 'Probleme')} mit Adressen`,
  'volumes.pending.noClass': (p: { storageClass: string }) =>
    `Die StorageClass ${p.storageClass} gibt es in diesem Cluster nicht, deshalb legt niemand das Volume an.`,
  'explain.routes':
    'Vergleicht jeden Ingress, jede HTTPRoute und IngressRoute mit den Services und Pods: Service oder Port fehlt, oder kein Workload passt zum selector. Workloads, die absichtlich auf 0 stehen, zählen nicht. Für TLS-Hosts zusätzlich das Zertifikat, das der Ingress-Controller im Cluster ausliefert; geht das nicht, bleibt der Host ungeprüft.',

  // ---------- workloads ----------
  'module.pods.name': 'Workloads',
  'module.pods.description': 'Abstürzende Container, hängende Rollouts, fehlgeschlagene Jobs.',
  'pods.title': (p: { workload: string; reason: string; pods: number }) =>
    `${p.workload}: ${p.reason}${p.pods > 1 ? ` (${p.pods} Pods)` : ''}`,
  'pods.broken.cause': (p: { message?: string; exitReason?: string; exitCode?: number; restarts: number }) =>
    [
      p.message,
      p.exitReason !== undefined ? `Letzter Exit: ${p.exitReason} (Code ${p.exitCode}).` : '',
      `${p.restarts} Neustarts.`,
    ]
      .filter(Boolean)
      .join(' '),
  'pods.oom.title': (p: { workload: string; reason: string; pods: number }) =>
    `${p.workload}: OOMKilled${p.pods > 1 ? ` (${p.pods} Pods)` : ''}`,
  'pods.oom.cause': (p: { container: string; limit: string; restarts: number }) =>
    `Der Container ${p.container} braucht mehr Speicher als sein Limit von ${p.limit} und wird beendet (OOMKilled, ${p.restarts} Neustarts). Ein Neustart hilft nicht: erhöhe das Memory-Limit.`,
  'pods.oom.noLimit': (p: { container: string; restarts: number }) =>
    `Der Container ${p.container} wurde wegen Speichermangel beendet (OOMKilled, ${p.restarts} Neustarts), ohne eigenes Memory-Limit: dem Node ging der Speicher aus. Ein Neustart hilft nicht: setze Request und Limit passend oder entlaste den Node.`,
  'pods.configChanged.cause': (p: { name: string; cause: string }) =>
    `ConfigMap ${p.name} wurde nach dem letzten Start geändert: ein Neustart lädt sie sofort. ${p.cause}`,
  'pods.terminating.title': (p: { pod: string; age: string }) => `Pod ${p.pod} hängt seit ${p.age} in Terminating`,
  'pods.terminating.notReady': (p: { node: string }) =>
    `Sein Node ${p.node} ist NotReady: kein Kubelet bestätigt das Ende, also bleibt der Pod stehen und ein Ersatz startet nicht.`,
  'pods.terminating.nodeGone': (p: { node: string }) =>
    `Sein Node ${p.node} existiert nicht mehr: kein Kubelet bestätigt das Ende, also bleibt der Pod stehen und ein Ersatz startet nicht.`,
  'pods.finished.title': (p: { n: number; namespace: string }) =>
    `${p.n} beendete${p.n === 1 ? 'r Pod' : ' Pods'} in ${p.namespace}`,
  'pods.finished.cause': (p: { evicted: number; others: number; names: string; more: number }) =>
    `${[p.evicted ? `${p.evicted} verdrängt (Evicted)` : '', p.others ? `${p.others} fehlgeschlagen oder ohne Job` : ''].filter(Boolean).join(', ')}: ${p.names}${p.more ? ` und ${p.more} weitere` : ''}. Sie laufen nicht mehr und können weg.`,
  'pods.pending.cause': (p: { age: string; message?: string }) =>
    `Seit ${p.age} nicht gestartet. ${p.message ?? ''}`.trim(),
  'workloads.title': (p: { workload: string; ready: number; desired: number }) =>
    `${p.workload}: ${p.ready}/${p.desired} bereit`,
  'workloads.orphaned.title': (p: { statefulSet: string; n: number }) =>
    p.n === 1
      ? `Ein alter Pod gehört nicht zu StatefulSet ${p.statefulSet}`
      : `${p.n} alte Pods gehören nicht zu StatefulSet ${p.statefulSet}`,
  'workloads.orphaned.cause': (p: { pods: string; n: number }) =>
    p.n === 1
      ? `${p.pods} stammt vom gelöschten StatefulSet gleichen Namens, aber der selector des neuen passt nicht zu seinen Labels. Es übernimmt ihn nicht und kann seinen eigenen Pod mit diesem Namen nicht anlegen. Lösche den alten Pod, wenn das neue übernehmen soll; seine Volumes bleiben.`
      : `${p.pods} stammen vom gelöschten StatefulSet gleichen Namens, aber der selector des neuen passt nicht zu ihren Labels. Es übernimmt sie nicht und kann seine eigenen Pods mit diesen Namen nicht anlegen. Lösche die alten Pods, wenn das neue übernehmen soll; ihre Volumes bleiben.`,
  'workloads.stuck': 'Rollout hängt (ProgressDeadlineExceeded).',
  'workloads.noneReady.daemonSet': 'Kein Pod des DaemonSets ist bereit.',
  'workloads.noneReady.replica': 'Kein Replica ist bereit.',
  'workloads.someNotReady': (p: { missing: number; desired: number }) => `${p.missing} von ${p.desired} nicht bereit.`,
  'jobs.cron.title': (p: { cron: string }) => `CronJob ${p.cron}: letzter Lauf fehlgeschlagen`,
  'jobs.job.title': (p: { job: string }) => `Job ${p.job} fehlgeschlagen`,
  'jobs.failed': 'Job fehlgeschlagen.',
  'pods.stat.running': 'Pods aktiv',
  'pods.stat.cronJobs': 'CronJobs',
  'pods.stat.restarts': 'Neustarts gesamt',
  'pods.summary.ok': (p: { n: number }) => `${p.n} Workloads laufen sauber`,
  'pods.summary.problems': (p: { n: number }) => `${p.n} Workload${p.n > 1 ? 's' : ''} mit Problemen`,

  // ---------- volumes ----------
  'module.volumes.name': 'Volumes',
  'module.volumes.description': 'PVCs, die hängen, verloren gingen oder volllaufen.',
  'volumes.lost.title': (p: { pvc: string }) => `PVC ${p.pvc} verloren`,
  'volumes.lost.cause': 'Das zugehörige PersistentVolume existiert nicht mehr.',
  'volumes.pending.title': (p: { pvc: string; age: string }) => `PVC ${p.pvc} wartet seit ${p.age}`,
  'volumes.pending.cause': (p: { storageClass?: string }) =>
    `Kein Volume bereitgestellt. StorageClass: ${p.storageClass ?? 'Standard'}. Bei WaitForFirstConsumer wartet es, bis ein Pod es nutzt.`,
  'volumes.full.title': (p: { volume: string; pct: number }) => `Volume ${p.volume} zu ${p.pct} % voll`,
  'volumes.full.cause': (p: { used: string; total: string }) =>
    `${p.used} von ${p.total} belegt. Vergrößern geht, wenn die StorageClass allowVolumeExpansion erlaubt.`,
  'volumes.full.cnpg': (p: { used: string; total: string; cluster: string }) =>
    `${p.used} von ${p.total} belegt. Das Volume gehört zum CloudNativePG-Cluster ${p.cluster}: vergrößere dort storage.size, der Operator passt die Volumes an.`,
  'volumes.stat.bound': 'PVCs gebunden',
  'volumes.stat.reserved': 'Reserviert',
  'volumes.stat.storageClasses': 'StorageClasses',
  'volumes.summary.ok': (p: { n: number }) => `${p.n} Volumes, alle gebunden`,
  'volumes.summary.problems': (p: { n: number }) => (p.n === 1 ? '1 Volume-Problem' : `${p.n} Volume-Probleme`),

  // ---------- disruption budgets ----------
  'module.pdb.name': 'Disruption Budgets',
  'module.pdb.description': 'PodDisruptionBudgets, die Node-Drains (kured, Upgrades) blockieren.',
  'pdb.title': (p: { pdb: string }) => `PDB ${p.pdb} blockiert Node-Drains`,
  'pdb.cause': (p: { rule: string; pods: number }) =>
    `${p.rule} bei ${n1(p.pods, 'Pod', 'Pods')}: keine Unterbrechung erlaubt. Ein Drain (kured, Upgrade) kommt an diesem Pod nicht vorbei und wartet, bis er abbricht (bei kured nach --drain-timeout, danach kein Neustart). Mehr Replicas oder maxUnavailable: 1.`,
  'pdb.cause.cnpgSingle': (p: { cluster: string }) =>
    `CloudNativePG-Cluster ${p.cluster} hat nur eine Instanz: kein Replica, auf das der Operator den Primary umschalten könnte. Ein Drain (kured, Upgrade) wartet, bis er abbricht. instances: 2 oder mehr, oder enablePDB: false.`,
  'pdb.stat.count': 'PDBs',
  'pdb.stat.blocking': 'Blockieren Drains',
  'pdb.summary.blocking': (p: { n: number }) => `${p.n} blockieren Node-Drains`,
  'pdb.summary.ok': (p: { n: number }) => `${p.n} PDBs, keiner blockiert`,

  // ---------- autoscalers ----------
  'module.hpa.name': 'Autoscaler',
  'module.hpa.description': 'HorizontalPodAutoscaler am Limit oder ohne Messwerte.',
  'hpa.noMetrics.title': (p: { target: string }) => `Autoscaler für ${p.target} misst nichts`,
  'hpa.noMetrics.cause': (p: { message: string }) =>
    `${p.message}. Ohne Messwerte bleibt die Replica-Zahl stehen, auch unter Last.`,
  'hpa.cannotScale.title': (p: { target: string }) => `Autoscaler für ${p.target} kann nicht skalieren`,
  'hpa.atMax.title': (p: { target: string; max: string }) => `${p.target} läuft am Maximum (${p.max} Replicas)`,
  'hpa.atMax.cause': (p: { desired?: string }) =>
    `Der Autoscaler will ${p.desired ?? 'mehr'} Replicas, darf aber nicht. Last zu hoch, oder maxReplicas zu klein.`,
  'hpa.stat.count': 'Autoscaler',
  'hpa.stat.atMax': 'Am Maximum',
  'hpa.summary.problems': (p: { n: number }) => `${p.n} mit Problemen`,
  'hpa.summary.ok': (p: { n: number }) => `${p.n} Autoscaler arbeiten`,

  // ---------- security posture ----------
  'module.security.name': 'Sicherheit',
  'module.security.description':
    'Privilegierte Container, Zugriff auf den Node, root, fehlende Speicherlimits und Images ohne feste Version.',
  'security.privileged.title': (p: { ns: string; n: number }) =>
    `${p.ns}: ${workloads(p.n)} mit privilegierten Containern`,
  'security.privileged.why':
    'Ein privilegierter Container darf auf dem Node alles: wer ihn übernimmt, übernimmt die Maschine.',
  'security.privileged.fix':
    'securityContext.privileged entfernen; braucht das Programm Geräte oder Netzwerkrechte, nur die nötigen capabilities setzen.',
  'security.host-access.title': (p: { ns: string; n: number }) => `${p.ns}: ${workloads(p.n)} mit Zugriff auf den Node`,
  'security.host-access.why':
    'hostNetwork, hostPID, hostIPC und hostPath öffnen dem Pod Netz, Prozesse oder Dateien des Nodes.',
  'security.host-access.fix': 'Wo es geht entfernen; für Daten ein PersistentVolume statt hostPath nutzen.',
  'security.root.title': (p: { ns: string; n: number }) =>
    `${p.ns}: ${workloads(p.n)} ${p.n === 1 ? 'läuft' : 'laufen'} womöglich als root`,
  'security.root.why':
    'Weder runAsNonRoot noch eine runAsUser über 0 ist gesetzt, also entscheidet das Image, und viele Images laufen als root.',
  'security.root.fix':
    'securityContext.runAsNonRoot: true setzen, dazu runAsUser, falls das Image keinen eigenen Nutzer hat.',
  'security.no-memory-limit.title': (p: { ns: string; n: number }) => `${p.ns}: ${workloads(p.n)} ohne Speicherlimit`,
  'security.no-memory-limit.why':
    'Ohne Speicherlimit kann ein Container den RAM des Nodes aufbrauchen, dann beendet der Kernel irgendeinen Pod.',
  'security.no-memory-limit.fix': 'resources.limits.memory setzen, etwa auf das Doppelte des üblichen Verbrauchs.',
  'security.mutable-image.title': (p: { ns: string; n: number }) =>
    `${p.ns}: ${workloads(p.n)} mit Image ohne feste Version`,
  'security.mutable-image.why':
    'Mit latest oder ohne Tag kann jeder Neustart eine andere Version ziehen, und niemand sieht, was läuft.',
  'security.mutable-image.fix': 'Eine feste Version oder einen Digest angeben.',
  'security.host-access.short': 'Zugriff auf den Node',
  'security.root.short': 'läuft womöglich als root',
  'security.no-memory-limit.short': 'ohne Speicherlimit',
  'security.mutable-image.short': 'Image ohne feste Version',
  'security.privileged.short': 'privilegierter Container',
  'security.accept.noReason': (p: { names: string; key: string }) =>
    `kubernanny.io/accept bei ${p.names} nennt ${p.key} ohne Grund, deshalb zählt es weiter. Nach dem Doppelpunkt einen Grund angeben.`,
  'security.accept.how': (p: { key: string }) =>
    `Bewusst so? Am Workload die Annotation kubernanny.io/accept: "${p.key}: <Grund>" setzen.`,
  'security.accept.title': (p: { ns: string; n: number }) =>
    `${p.ns}: kubernanny.io/accept bei ${workloads(p.n)} nicht verstanden`,
  'security.accept.unknown': (p: { name: string; keys: string }) => `${p.name}: unbekannter Schlüssel ${p.keys}.`,
  'security.accept.refused': (p: { name: string; keys: string }) =>
    `${p.name}: ${p.keys} lässt sich nicht akzeptieren, ein privilegierter Container bleibt eine Warnung.`,
  'security.accept.keys': (p: { keys: string }) =>
    `Erlaubte Schlüssel: ${p.keys}. Jeder Eintrag braucht einen Grund, etwa "root: das Image startet als root und gibt die Rechte selbst ab".`,
  'security.cause': (p: { why: string; affected: string; fix: string }) =>
    `${p.why} Betroffen: ${p.affected}. ${p.fix}`,
  'security.affectedMore': (p: { names: string; more: number }) => `${p.names} und ${p.more} weitere`,
  'security.stat.findings': 'Befunde',
  'security.stat.privileged': 'Privilegiert',
  'security.stat.namespaces': 'Namespaces mit Hinweisen',
  'security.stat.exempt': 'Ausgenommen',
  'security.stat.exemptValue': (p: { n: number }) => `${p.n} System-Namespaces`,
  'security.summary.ok': 'Nichts aufgefallen',
  'security.summary.okAccepted': (p: { n: number }) => `Nichts aufgefallen, ${p.n} bewusst akzeptiert`,
  'security.summary.privileged': (p: { n: number }) =>
    `Privilegierte Container in ${n1(p.n, 'Namespace', 'Namespaces')}`,
  'security.summary.hints': (p: { n: number; namespaces: number }) =>
    `${n1(p.n, 'Hinweis', 'Hinweise')} in ${n1(p.namespaces, 'Namespace', 'Namespaces')}`,

  // ---------- known vulnerabilities ----------
  'module.vulnerabilities.name': 'Bekannte Schwachstellen',
  'module.vulnerabilities.description':
    'Gleicht nur die Version von Kubernetes und die Versionen von 19 erkannten Komponenten mit OSV.dev ab, nicht deine eigenen Images und ihre Bibliotheken. Jedes Image prüft Trivy Operator im Cluster; Kubernanny liest dessen Berichte.',
  'vulnerabilities.privacy.osv':
    'Schickt Namen und Versionen der Komponenten an api.osv.dev (Google). Keine Clusterdaten, keine Namen von Workloads.',
  'vulnerabilities.privacy.other': (p: { host: string }) =>
    `Schickt Namen und Versionen der Komponenten an ${p.host}. Keine Clusterdaten, keine Namen von Workloads.`,
  'vulnerabilities.noDatabase': 'keine Schwachstellen-Datenbank eingerichtet',
  'vulnerabilities.unreachable': (p: { host: string; message: string }) => `${p.host} nicht erreichbar: ${p.message}`,
  'vulnerabilities.unexpectedAnswer': 'unerwartete Antwort auf querybatch',
  'vulnerabilities.level.critical': 'kritisch',
  'vulnerabilities.level.high': 'hoch',
  'vulnerabilities.level.medium': 'mittel',
  'vulnerabilities.level.low': 'niedrig',
  'vulnerabilities.level.unknown': 'ohne Einstufung',
  'vulnerabilities.rated': (p: { level: string; score: number }) =>
    `${p.level}, CVSS ${p.score.toFixed(1).replace('.', ',')}`,
  'vulnerabilities.advisory': (p: { id: string; rating: string }) => `${p.id} (${p.rating})`,
  'vulnerabilities.worst.one': (p: { advisories: string[] }) => `${p.advisories.join(', ')}.`,
  'vulnerabilities.worst.many': (p: { advisories: string[] }) => `Am schwersten: ${p.advisories.join(', ')}.`,
  'vulnerabilities.fixed': (p: { version: string }) => `Behoben in ${p.version}.`,
  'vulnerabilities.fixedSome': (p: { version: string; open: number }) =>
    `Behoben in ${p.version}, für ${p.open} gibt es noch kein Update.`,
  'vulnerabilities.noFix': 'Noch ist kein Update bekannt, das sie behebt.',
  'vulnerabilities.bundled':
    'Kommt meist mit deiner Kubernetes-Distribution: Deren Update bringt in der Regel auch die neue Version.',
  'vulnerabilities.exposed': 'Über einen Ingress von außen erreichbar.',
  'vulnerabilities.title': (p: { name: string; version: string; n: number }) =>
    `${p.name} ${p.version}: ${p.n === 1 ? '1 bekannte Schwachstelle' : `${p.n} bekannte Schwachstellen`}`,
  'vulnerabilities.stat.checked': 'Geprüft',
  'vulnerabilities.stat.versions': (p: { n: number }) => n1(p.n, 'Version', 'Versionen'),
  'vulnerabilities.stat.critical': 'Kritisch',
  'vulnerabilities.stat.high': 'Hoch',
  'vulnerabilities.stat.medium': 'Mittel',
  'vulnerabilities.stat.lowOrUnrated': 'Niedrig oder ohne Einstufung',
  'vulnerabilities.stat.unmatched': 'Ohne Abgleich',
  'vulnerabilities.stat.accepted': 'Als nicht zutreffend markiert',
  'vulnerabilities.acceptedNote': (p: { n: number }) => `${p.n} weitere als nicht zutreffend markiert.`,
  'vulnerabilities.summary.none': (p: { n: number }) =>
    `Keine bekannten Schwachstellen in ${n1(p.n, 'Version', 'Versionen')}, nur Kubernetes und erkannte Komponenten`,
  'vulnerabilities.summary.noneTrivy': (p: { n: number }) =>
    `Keine bekannten Schwachstellen in ${n1(p.n, 'Version', 'Versionen')}, jedes Image prüft Trivy Operator`,
  'vulnerabilities.stat.scope': 'Gleicht ab',
  'vulnerabilities.scope': (p: { n: number }) =>
    `Kubernetes und ${p.n} erkannte Komponenten, nicht deine eigenen Images`,
  'vulnerabilities.stat.everyImage': 'Jedes Image',
  'vulnerabilities.trivy.missing':
    'Für jedes Image, auch deine eigenen: Trivy Operator installieren, Kubernanny liest seine Berichte',
  'vulnerabilities.trivy.found': 'Trivy Operator gefunden: jedes Image wird geprüft',
  'vulnerabilities.trivy.off': 'Trivy Operator gefunden, seine Prüfung ist abgeschaltet',
  'vulnerabilities.stat.byTrivy': 'Trivy Operator übernimmt',
  'vulnerabilities.summary.affected': (p: { n: number }) =>
    `${n1(p.n, 'Komponente', 'Komponenten')} mit bekannten Schwachstellen`,
  'vulnerabilities.summary.stale': (p: { summary: string; age: string; host: string }) =>
    `${p.summary} (Stand vor ${p.age}, ${p.host} gerade nicht erreichbar)`,

  // ---------- integrations, shared ----------
  'integration.noServiceOnPort': (p: { port: number }) => `Kein Service mit Port ${p.port} gefunden`,
  'integration.noService': 'Kein Service gefunden',
  'integration.noReachableService': 'Kein erreichbarer Service gefunden',

  // ---------- Longhorn ----------
  'longhorn.volume.title': (p: { volume: string; robustness: string }) =>
    `Volume ${p.volume} ${({ degraded: 'beeinträchtigt', faulted: 'ausgefallen' } as Record<string, string>)[p.robustness] ?? p.robustness}`,
  'longhorn.volume.faulted': (p: { users?: string }) =>
    `Kein gesundes Replica mehr. Das Volume ist nicht nutzbar${p.users ? ` (${p.users})` : ''}.`,
  'longhorn.volume.degraded': (p: { replicas: string }) =>
    `Weniger gesunde Replicas als die geforderten ${p.replicas}. Longhorn baut neu auf, solange ein Node mit Platz frei ist.`,
  'longhorn.node.title': (p: { node: string }) => `Longhorn-Node ${p.node} nicht bereit`,
  'longhorn.node.cause': 'Longhorn-Manager auf dem Node antwortet nicht.',
  'longhorn.capacity.title': (p: { free: string }) => `Longhorn: nur noch ${p.free} frei`,
  'longhorn.capacity.cause': (p: { pct: number }) =>
    `${p.pct} % der Platten belegt. Neue Replicas finden bald keinen Platz.`,
  'longhorn.backupTarget.title': 'Longhorn erreicht das Backup-Ziel nicht',
  'longhorn.backupTarget.cause': (p: { url: string; reason?: string }) =>
    `${p.url}: ${p.reason ?? 'nicht verfügbar'}. Solange laufen keine Volume-Backups.`,
  'longhorn.backup.failed.title': (p: { volume: string }) => `Backup von Volume ${p.volume} fehlgeschlagen`,
  'longhorn.backup.failed.cause': 'Longhorn meldet Error.',
  'longhorn.backup.old.title': (p: { volume: string; age: string }) =>
    `Letztes Backup von Volume ${p.volume} vor ${p.age}`,
  'longhorn.backup.none.title': (p: { volume: string }) => `Volume ${p.volume} ohne erfolgreiches Backup`,
  'longhorn.backup.old.cause':
    'Der RecurringJob für Backups scheint nicht mehr zu laufen, oder das Volume ist ihm nicht mehr zugeordnet.',
  'longhorn.backup.cronjob.cause':
    'Das Volume nutzt nur ein CronJob, eingehängt ist es nur, solange ein Job läuft. Longhorns RecurringJobs sichern ausgehängte Volumes nicht: Das nächtliche Backup klappt nur, wenn zufällig gerade ein Job läuft. Abhilfe: die Longhorn-Einstellung allow-recurring-job-while-volume-detached auf true, dann hängt Longhorn das Volume für das Backup selbst ein.',
  'longhorn.backup.cronjob.settingOn.cause':
    'Das Volume nutzt nur ein CronJob, eingehängt ist es nur, solange ein Job läuft. Die Longhorn-Einstellung allow-recurring-job-while-volume-detached ist an, das nächtliche Backup hängt das Volume also selbst ein. Wurde sie eben erst eingeschaltet, holt das nächste nächtliche Backup es nach. Sonst läuft der RecurringJob für Backups nicht mehr, oder das Volume ist ihm nicht mehr zugeordnet.',
  'longhorn.backup.detached.cause':
    'Das Volume ist nicht eingehängt. Longhorns RecurringJobs sichern ausgehängte Volumes nicht (Einstellung allow-recurring-job-while-volume-detached), und es ändert sich auch nichts darauf.',
  'longhorn.stat.orphaned': 'Backups gelöschter Volumes',
  'longhorn.orphaned.value': (p: { backups: number; volumes: number }) =>
    `${p.backups} (${n1(p.volumes, 'Volume', 'Volumes')})`,
  'longhorn.stat.healthy': 'Volumes gesund',
  'longhorn.stat.total': 'Volumes gesamt',
  'longhorn.stat.diskFree': 'Platte frei',
  'longhorn.stat.scheduled': 'Zugesagt',
  'longhorn.stat.nodes': 'Longhorn-Nodes',
  'longhorn.stat.backupTarget': 'Backup-Ziel',
  'longhorn.target.unreachable': 'nicht erreichbar',
  'longhorn.target.reachable': 'erreichbar',
  'longhorn.summary.ok': (p: { n: number }) => `${p.n} Volumes eingehängt, alle Replicas gesund`,

  // ---------- cert-manager ----------
  'certificates.expired.title': (p: { host: string }) => `Zertifikat ${p.host} abgelaufen`,
  'certificates.expired.cause': (p: { age: string; message?: string }) =>
    `Abgelaufen vor ${p.age}. ${p.message ?? ''}`.trim(),
  'certificates.notReady.title': (p: { host: string }) => `Zertifikat ${p.host} nicht bereit`,
  'certificates.notReady.cause': 'cert-manager meldet Ready=False.',
  'certificates.expiring.title': (p: { host: string; age: string }) => `Zertifikat ${p.host} läuft in ${p.age} ab`,
  'certificates.expiring.cause': (p: { planned?: string }) =>
    `Die automatische Verlängerung hätte längst greifen sollen${p.planned ? ` (geplant: ${p.planned})` : ''}. Logs von cert-manager und die Challenges prüfen.`,
  'certificates.issuer.title': (p: { issuer: string }) => `ClusterIssuer ${p.issuer} nicht bereit`,
  'certificates.issuer.cause': 'Neue Zertifikate können nicht ausgestellt werden.',
  'certificates.stat.ready': 'Zertifikate bereit',
  'certificates.stat.issuers': 'ClusterIssuer',
  'certificates.stat.nextExpiry': 'Nächster Ablauf',
  'certificates.nextExpiry': (p: { host: string; age: string }) => `${p.host} in ${p.age}`,
  'certificates.summary.ok': (p: { n: number }) => `${n1(p.n, 'Zertifikat', 'Zertifikate')} gültig`,

  // ---------- Argo CD ----------
  'argocd.health.title': (p: { app: string; health: string }) => `ArgoCD-App ${p.app} ${p.health}`,
  'argocd.health.cause': (p: { health: string }) => `Health ist ${p.health}.`,
  'argocd.opStuck.title': (p: { app: string; age: string }) => `Sync von ${p.app} läuft seit ${p.age}`,
  'argocd.opStuck.cause': 'Die Operation kommt nicht zum Ende, und solange sie läuft, startet kein weiterer Sync.',
  'argocd.syncFailed.title': (p: { app: string }) => `Sync von ${p.app} fehlgeschlagen`,
  'argocd.syncFailed.cause': 'Letzte Operation fehlgeschlagen.',
  'argocd.drift.title': (p: { app: string }) => `ArgoCD-App ${p.app} weicht von Git ab`,
  'argocd.drift.cause':
    'Automatischer Sync ist an, trotzdem weicht der Cluster ab: ein Sync hängt, oder eine Ressource wird außerhalb von Git geändert.',
  'argocd.pending.title': (p: { app: string }) => `ArgoCD-App ${p.app}: Änderung wartet auf Sync`,
  'argocd.pending.longCause': (p: { age: string }) =>
    `Manueller Sync: im Repo liegt eine Änderung, und der letzte Sync ist ${p.age} her. Vergessen? Unter "Bereit zum Sync" steht, was sich ändert.`,
  'argocd.comparison.title': (p: { app: string }) => `ArgoCD kann ${p.app} nicht vergleichen`,
  'argocd.stat.apps': 'Apps',
  'argocd.stat.synced': 'Synchron',
  'argocd.stat.healthy': 'Gesund',
  'argocd.stat.automated': 'Automatischer Sync',
  'argocd.summary.ok': (p: { n: number }) => `${p.n} Apps synchron und gesund`,
  'argocd.summary.waiting': (p: { n: number }) => (p.n === 1 ? '1 App bereit zum Sync' : `${p.n} Apps bereit zum Sync`),
  'argocd.summary.problems': (p: { outOfSync: number; unhealthy: number }) =>
    `${p.outOfSync} nicht synchron, ${p.unhealthy} nicht gesund`,

  // ---------- CloudNativePG ----------
  'cnpg.noInstance.title': (p: { cluster: string }) => `Postgres ${p.cluster} ohne bereite Instanz`,
  'cnpg.noInstance.cause': 'Keine Instanz bereit.',
  'cnpg.instances.title': (p: { cluster: string; ready: number; wanted: number }) =>
    `Postgres ${p.cluster}: ${p.ready}/${p.wanted} Instanzen bereit`,
  'cnpg.instances.cause': 'Nicht alle Instanzen bereit.',
  'cnpg.archiving.title': (p: { cluster: string }) => `WAL-Archivierung von ${p.cluster} schlägt fehl`,
  'cnpg.archiving.cause': (p: { message?: string }) =>
    `${p.message ?? ''} Der Primary hält jedes nicht hochgeladene WAL-Segment, bis sein Volume voll ist.`.trim(),
  'cnpg.backupFailed.title': (p: { cluster: string }) => `Letztes Backup von ${p.cluster} fehlgeschlagen`,
  'cnpg.noBackup.title': (p: { cluster: string }) => `Postgres ${p.cluster}: noch kein Backup`,
  'cnpg.noBackup.cause': 'Backup ist konfiguriert, aber es gibt kein erfolgreiches Base-Backup.',
  'cnpg.oldBackup.title': (p: { cluster: string; age: string }) => `Letztes Backup von ${p.cluster} vor ${p.age}`,
  'cnpg.oldBackup.failing': (p: { at: string }) => `Seitdem fehlgeschlagen, zuletzt ${p.at}.`,
  'cnpg.oldBackup.expected': (p: { hours: number }) =>
    `Erwartet höchstens alle ${p.hours} h. Läuft der ScheduledBackup noch?`,
  'cnpg.stat.clusters': 'Cluster',
  'cnpg.stat.instancesReady': 'Instanzen bereit',
  'cnpg.stat.oldestBackup': 'Ältestes letztes Backup',
  'cnpg.summary.ok': (p: { n: number }) => `${n1(p.n, 'Cluster', 'Cluster')}, Backups aktuell`,

  // ---------- Prometheus, Alertmanager, Grafana, Loki ----------
  'alerts.cause': 'Prometheus-Regel feuert.',
  'alertmanager.stat.firing': 'Feuernd',
  'alertmanager.stat.critical': 'Davon kritisch',
  'alertmanager.stat.silenced': 'Stummgeschaltet',
  'alertmanager.summary.none': 'Keine Alerts',
  'alertmanager.summary.firing': (p: { n: number }) => n1(p.n, 'Alert feuert', 'Alerts feuern'),
  'prometheus.down.title': (p: { job: string; n: number }) => `Scrape-Ziel ${p.job} down (${p.n})`,
  'prometheus.down.cause': (p: { targets: string }) =>
    `Prometheus erreicht ${p.targets} nicht. Metriken und Alerts dazu fehlen.`,
  'prometheus.stat.reachable': 'Ziele erreichbar',
  'prometheus.stat.jobs': 'Jobs',
  'prometheus.stat.series': 'Zeitreihen',
  'prometheus.summary.ok': (p: { n: number }) => `${p.n} Ziele, alle erreichbar`,
  'prometheus.summary.down': (p: { down: number; total: number }) => `${p.down} von ${p.total} Zielen down`,
  'grafana.database.title': 'Grafana erreicht ihre Datenbank nicht',
  'grafana.database.cause': (p: { state?: string }) => `/api/health meldet database: ${p.state ?? 'unbekannt'}.`,
  'grafana.summary.ok': 'Erreichbar, Datenbank ok',
  'grafana.summary.noDatabase': 'Datenbank nicht erreichbar',
  'loki.notReady.title': 'Loki nicht bereit',
  'loki.stat.linesPerSecond': 'Zeilen/s',
  'loki.summary.ok': 'Nimmt Logs an',
  'loki.summary.notReady': 'Nicht bereit',

  // ---------- maintenance: kured, system-upgrade-controller, metrics-server ----------
  'kured.stat.rebooting': 'Startet gerade neu',
  'kured.lock.title': (p: { age: string }) => `kured-Sperre hängt seit ${p.age}`,
  'kured.lock.cause': (p: { node: string }) =>
    `${p.node} hält die Neustart-Sperre. Solange startet kein anderer Node neu und Sicherheitsupdates warten.`,
  'kured.summary.rebooting': (p: { node: string }) => `Startet ${p.node} neu`,
  'kured.summary.waiting': (p: { n: number }) => `${n1(p.n, 'Node wartet', 'Nodes warten')} auf das nächste Fenster`,
  'kured.summary.none': 'Kein Neustart nötig',
  'kured.summary.idle': 'Kein Neustart im Gange',
  'upgrade.unresolved.title': (p: { plan: string }) => `Upgrade-Plan ${p.plan}: Version nicht auflösbar`,
  'upgrade.summary.running': 'Upgrade läuft',
  'upgrade.summary.ok': (p: { n: number }) => `${n1(p.n, 'Plan', 'Pläne')}, nichts offen`,
  'metricsServer.noValues.title': 'metrics-server liefert keine Werte',
  'metricsServer.noValues.cause':
    'kubectl top, HPAs und die Auslastung in Kubernanny fehlen. Oft fehlt --kubelet-insecure-tls oder der APIService ist nicht verfügbar.',
  'metricsServer.stat.nodes': 'Nodes mit Werten',
  'metricsServer.summary.ok': 'Liefert Auslastung',
  'metricsServer.summary.none': 'Keine Werte',

  // ---------- Velero ----------
  'velero.manual': '(manuell)',
  'velero.failed.title': (p: { schedule: string; phase: string }) => `Velero-Backup ${p.schedule}: ${p.phase}`,
  'velero.failed.cause': (p: { errors: number; warnings: number; backup: string }) =>
    `${p.errors} Fehler, ${p.warnings} Warnungen. velero backup logs ${p.backup}`,
  'velero.old.title': (p: { schedule: string; age: string }) => `Velero-Backup ${p.schedule} vor ${p.age}`,
  'velero.old.cause': 'Der Schedule läuft nicht mehr wie erwartet.',
  'velero.summary.ok': (p: { n: number }) => `${n1(p.n, 'Zeitplan', 'Zeitpläne')}, letzte Läufe ok`,

  // ---------- operators with a Ready condition (Flux, External Secrets, Infisical) ----------
  'ready.notReady.title': (p: { kind: string; name: string }) => `${p.kind} ${p.name} nicht bereit`,
  'ready.notReady.cause': (p: { label: string; condition: string }) => `${p.label} meldet ${p.condition}.`,
  'ready.stat.value': (p: { ready: number; total: number }) => `${p.ready}/${p.total} bereit`,
  'ready.summary.ok': 'Alles bereit',
  'ready.summary.problems': (p: { n: number }) => `${p.n} nicht bereit`,
  'ready.forbidden': (p: { kinds: string }) =>
    `Keine Berechtigung, ${p.kinds} zu lesen. Ist das Helm-Chart auf dem Stand des Agents?`,
  'ready.noApi': (p: { kinds: string }) => `Keine API-Version gefunden, die der Agent kennt (${p.kinds}).`,
  'ready.summary.pending': (p: { n: number }) => `${p.n} noch ohne Status vom Controller`,

  // ---------- history charts ----------
  'history.cpu': 'CPU',
  'history.memory': 'RAM',
  'history.netIn': 'Netz rein',
  'history.netOut': 'Netz raus',
  'history.restarts': 'Container-Neustarts',
  'history.etcdFsync': 'etcd WAL fsync p99',
  'history.apiserverP99': 'API-Server p99',

  // ---------- actions ----------
  'action.restart.label': 'Workloads neu starten',
  'action.restart.description': 'Deployment, StatefulSet oder DaemonSet eines Problems neu starten.',
  'action.argocd-sync.label': 'Argo CD: Sync',
  'action.argocd-sync.description': 'Eine nicht synchrone App synchronisieren.',
  'action.argocd-refresh.label': 'Argo CD: neu einlesen',
  'action.argocd-refresh.description': 'Den Git-Stand einer App neu einlesen.',
  'action.cnpg-backup.label': 'CloudNativePG: Backup',
  'action.cnpg-backup.description': 'Ein überfälliges Backup sofort starten.',
  'action.logs.label': 'Logs lesen',
  'action.logs.description': 'Die letzten Zeilen eines abgestürzten Pods anzeigen.',
  'action.restart.effect':
    'Darf am betroffenen Workload die Annotation restartedAt setzen, wie kubectl rollout restart.',
  'action.argocd-sync.effect':
    'Darf einen Sync der betroffenen Argo-CD-App starten (Patch des Felds operation), mit den Sync-Optionen der App und, wenn gewählt, Server-Side Apply.',
  'action.argocd-refresh.effect': 'Darf an der betroffenen App die Annotation argocd.argoproj.io/refresh=hard setzen.',
  'action.argocd-rollback.label': 'Argo CD: Zurückrollen',
  'action.argocd-rollback.description':
    'Eine App mit manuellem Sync auf einen früher ausgerollten Stand zurücksetzen, auch ohne Problem.',
  'action.argocd-rollback.effect':
    'Darf einen Sync einer App mit manuellem Sync auf eine Revision aus ihrer Historie starten (gleiche Quelle, Patch des Felds operation). Nur mit actions.enabled im Helm-Chart.',
  'action.cnpg-backup.effect': 'Darf für den betroffenen Datenbank-Cluster ein Backup-Objekt anlegen.',
  'action.logs.effect': 'Liest nur die letzten 300 Zeilen des genannten Pods, ändert nichts.',
  'action.uncordon.label': 'Nodes freigeben (uncordon)',
  'action.uncordon.description': 'Einen Node, der lange ohne Grund cordoned ist, wieder für neue Pods öffnen.',
  'action.uncordon.effect':
    'Darf am betroffenen Node spec.unschedulable auf false setzen, wie kubectl uncordon. Sonst nichts an Nodes.',
  'action.job-rerun.label': 'Jobs neu ausführen',
  'action.job-rerun.description':
    'Einen fehlgeschlagenen Job erneut starten: aus der Vorlage des CronJobs oder als Kopie eines einzelnen Jobs.',
  'action.job-rerun.effect':
    'Darf Jobs anlegen (wie kubectl create job --from=cronjob/…). Nur mit actions.enabled im Helm-Chart.',
  'action.job-delete.label': 'Fehlgeschlagene Jobs löschen',
  'action.job-delete.description':
    'Einen fehlgeschlagenen Job samt Pods löschen, damit seine Warnung und Alarme dazu verschwinden. Der CronJob bleibt und läuft nach Plan weiter.',
  'action.job-delete.effect':
    'Darf Jobs löschen, deren Failed-Bedingung gesetzt ist, wie kubectl delete job. Die Admission-Policy lässt nichts anderes zu.',
  'action.reconcile-now.label': 'Sofort abgleichen',
  'action.reconcile-now.description':
    'Flux, External Secrets, Infisical oder cert-manager bitten, ein Objekt mit Problem sofort neu abzugleichen.',
  'action.reconcile-now.effect':
    'Darf am betroffenen Objekt eine Annotation setzen (Flux requestedAt, External Secrets force-sync, Infisical) oder ein Zertifikat erneuern lassen wie cmctl renew.',
  'action.cleanup-pods.label': 'Beendete Pods aufräumen',
  'action.cleanup-pods.description': 'Fehlgeschlagene und verdrängte Pods eines Namespace löschen. Laufende Pods nie.',
  'action.cleanup-pods.effect':
    'Darf Pods löschen, die beendet sind (Failed, oder Succeeded ohne Job). Die Admission-Policy lässt nichts anderes zu.',
  'action.force-delete-terminating.label': 'Hängende Pods entfernen',
  'action.force-delete-terminating.description':
    'Einen Pod, der auf einem ausgefallenen Node in Terminating hängt, sofort löschen.',
  'action.force-delete-terminating.effect':
    'Darf Pods, die schon gelöscht werden, ohne Wartezeit entfernen. Nur mit actions.enabled im Helm-Chart.',
  'action.longhorn-backup.label': 'Longhorn: Backup',
  'action.longhorn-backup.description':
    'Für ein Volume mit veraltetem Backup sofort einen Snapshot und ein Backup anlegen.',
  'action.longhorn-backup.effect':
    'Darf für das betroffene Volume einen Longhorn-Snapshot und ein Backup-Objekt anlegen.',
  'action.velero-backup.label': 'Velero: Backup',
  'action.velero-backup.description': 'Ein Backup aus der Vorlage eines Zeitplans sofort starten.',
  'action.velero-backup.effect':
    'Darf den Zeitplan lesen und daraus ein Backup-Objekt anlegen, wie velero backup create --from-schedule.',
  'action.argocd-terminate-op.label': 'Argo CD: Sync abbrechen',
  'action.argocd-terminate-op.description': 'Einen Sync beenden, der seit über 30 Minuten läuft.',
  'action.argocd-terminate-op.effect':
    'Darf bei der betroffenen App status.operationState.phase auf Terminating setzen, wie argocd app terminate-op. Nur mit actions.enabled im Helm-Chart.',
  'action.argocd-sync-prune.label': 'Argo CD: Sync mit Löschen',
  'action.argocd-sync-prune.description':
    'Beim Sync anbieten, Ressourcen zu löschen, die nicht mehr im Repo sind. Der Dialog zeigt jede einzeln und fragt noch einmal.',
  'action.argocd-sync-prune.effect':
    'Darf einen Sync mit prune starten: Argo CD löscht dann genau die Ressourcen der App, die es als nicht mehr im Repo meldet. Nur mit actions.enabled im Helm-Chart.',
  'action.argocd-sync-replace.label': 'Argo CD: Sync mit Ersetzen',
  'action.argocd-sync-replace.description':
    'Wenn Kubernetes den letzten Sync abgelehnt hat (etwa ein doppelter Port-Name), anbieten, die Objekte zu ersetzen statt zu patchen.',
  'action.argocd-sync-replace.effect':
    'Darf einen Sync mit Replace=true starten: Argo CD schreibt jedes Objekt der App mit kubectl replace so, wie es in Git steht. Felder, die andere gesetzt haben, gehen dabei verloren. Nur mit actions.enabled im Helm-Chart.',
  'action.config-change-hint.label': 'Geänderte ConfigMaps erkennen',
  'action.config-change-hint.description':
    'Bei einem abstürzenden Pod prüfen, ob eine ConfigMap aus seiner Umgebung nach dem Start geändert wurde, und dann den Neustart als Lösung anbieten.',
  'action.config-change-hint.effect':
    'Darf ConfigMaps im ganzen Cluster lesen (get). Kubernanny fragt nur ihre Metadaten ab, die Berechtigung reicht aber bis zum Inhalt. Nur mit actions.enabled im Helm-Chart.',
  'action.pvc-expand.label': 'Volumes vergrößern',
  'action.pvc-expand.description':
    'Ein fast volles Volume um ein Viertel vergrößern, wenn die StorageClass das erlaubt.',
  'action.pvc-expand.effect':
    'Darf die angeforderte Größe des betroffenen PVC erhöhen (höchstens um die Hälfte). Nur mit actions.enabled im Helm-Chart.',
  'action.statefulset-recreate.label': 'StatefulSet neu anlegen',
  'action.statefulset-recreate.description':
    'Wenn Kubernetes eine Änderung an einem StatefulSet ablehnt (etwa an volumeClaimTemplates), es ohne seine Pods löschen und die Argo-CD-App syncen, die es neu anlegt.',
  'action.statefulset-recreate.effect':
    'Darf ein StatefulSet, das Argo CD verwaltet, mit propagationPolicy Orphan löschen: Pods und Volumes bleiben, danach ein Sync der App. Nur mit actions.enabled im Helm-Chart.',
  'action.done.sync': (p: { app: string }) => `Sync von ${p.app} gestartet.`,
  'action.done.syncWith': (p: { app: string; options: string }) => `Sync von ${p.app} gestartet (${p.options}).`,
  'action.done.refresh': (p: { app: string }) => `Hard Refresh von ${p.app} angefordert.`,
  'action.done.restart': (p: { kind: string; name: string }) => `${p.kind} ${p.name} wird neu gestartet.`,
  'action.done.backup': (p: { cluster: string }) => `Backup von ${p.cluster} gestartet.`,
  'action.done.rollback': (p: { app: string; revision: string }) => `${p.app} wird auf ${p.revision} zurückgerollt.`,
  'action.done.uncordon': (p: { node: string }) => `${p.node} nimmt wieder Pods an.`,
  'action.done.jobRerunCron': (p: { cron: string }) => `Neuer Job aus ${p.cron} gestartet.`,
  'action.done.jobRerun': (p: { job: string }) => `${p.job} wird erneut ausgeführt.`,
  'action.done.jobDelete': (p: { job: string }) => `${p.job} gelöscht.`,
  'action.done.reconcile': (p: { kind: string; name: string }) => `${p.kind} ${p.name} wird abgeglichen.`,
  'action.done.renew': (p: { name: string }) => `Zertifikat ${p.name} wird neu ausgestellt.`,
  'action.done.cleanupPods': (p: { n: number; namespace: string }) =>
    `${p.n} Pod${p.n === 1 ? '' : 's'} in ${p.namespace} gelöscht.`,
  'action.done.forceDelete': (p: { pod: string }) => `${p.pod} entfernt.`,
  'action.done.longhornBackup': (p: { volume: string }) => `Backup von ${p.volume} gestartet.`,
  'action.done.veleroBackup': (p: { schedule: string }) => `Backup aus ${p.schedule} gestartet.`,
  'action.done.terminateOp': (p: { app: string }) => `Sync von ${p.app} wird abgebrochen.`,
  'action.done.recreate': (p: { target: string; app: string }) =>
    `${p.target} gelöscht, die Pods laufen weiter. Sync von ${p.app} gestartet: Argo CD legt es neu an.`,
  'action.done.recreatePending': (p: { target: string; app: string }) =>
    `${p.target} wird gelöscht, die Pods laufen weiter. Starte gleich einen Sync von ${p.app}, dann legt Argo CD es neu an.`,
  'action.done.pvcExpand': (p: { pvc: string; size: string }) => `${p.pvc} wird auf ${p.size} vergrößert.`,

  // ---------- API errors (the `message` next to a stable `code`) ----------
  'error.actionDisabled': 'Diese Aktion ist ausgeschaltet (Einstellungen des Clusters).',
  'error.issueGone': 'Das Problem besteht nicht mehr.',
  'error.actionNotOffered': (p: { type: string }) => `Dieses Problem bietet keine Aktion ${p.type}.`,
  'error.useLogsRoute': 'Logs über GET …/logs abrufen.',
  'error.actionUnknown': (p: { type: string }) => `Unbekannte Aktion ${p.type}.`,
  'error.veleroHooks': (p: { schedule: string; fields: string }) =>
    `Der Zeitplan ${p.schedule} nutzt ${p.fields}. Solche Backups startet Kubernanny nicht: die Admission-Policy kann sie nicht mit dem Zeitplan vergleichen. Starte es mit velero backup create --from-schedule.`,
  'error.jobPrivileged': (p: { job: string; what: string }) =>
    `${p.job} braucht ${p.what}. Solche Jobs legt Kubernanny nicht an. Starte ihn mit kubectl create job.`,
  'error.recreateNotManaged': (p: { target: string; app: string }) =>
    `${p.target} gehört nicht (mehr) zur Argo-CD-App ${p.app}. Der Agent löscht es nicht.`,
  'error.recreateRetention': (p: { target: string }) =>
    `${p.target} löscht beim Löschen seine Volumes (persistentVolumeClaimRetentionPolicy whenDeleted: Delete). Der Agent löscht es deshalb nicht.`,
  'error.targetChanged': 'Das Objekt hat sich inzwischen geändert. Lade neu und sieh es dir noch einmal an.',
  'error.pruneChanged':
    'Argo CD würde inzwischen andere Ressourcen löschen als die bestätigten. Lade neu und sieh dir die Liste noch einmal an.',
  'error.optionNotOffered': (p: { option: string }) => `Dieser Sync bietet die Option ${p.option} gerade nicht an.`,
  'error.optionsUnsupported': 'Nur ein Argo-CD-Sync nimmt Optionen an.',
  'error.optionsInvalid': 'Die Optionen sind ungültig: erlaubt sind prune (Liste), serverSideApply und replace.',
  'error.issueMissing': 'Parameter issue fehlt.',
  'error.deviceNotFound': 'Gerät nicht gefunden.',
  'error.adminOnly': 'Nur über die Admin-CLI im Pod.',
  'error.bodyMissing': 'Body fehlt.',
  'error.notificationsLocked':
    'Benachrichtigungen sind im Helm-Chart abgeschaltet (checks.disabled: [notifications]); es wird nichts gesendet.',
  'error.notifyTestFailed': (p: { error: string }) => `Die Testnachricht kam nicht an: ${p.error}`,
  'error.noChannel':
    'Kein Kanal eingerichtet. Setze NTFY_URL oder WEBHOOK_URL am Agent, oder schalte Push für ein Gerät ein.',
  'error.pushOff':
    'Push an die App ist in der Installation abgeschaltet (APP_PUSH=off) und lässt sich nur dort einschalten.',
  'error.pushDeviceOnly': 'Push lässt sich nur für ein gekoppeltes Gerät einrichten.',
  'error.pushNoRelay': 'Für Push an die App braucht der Agent ein Relay (RELAY_URL).',
  'error.pushInvalid':
    'Die Push-Anmeldung ist unvollständig: Token, Plattform (ios oder android) und Schlüssel fehlen oder sind ungültig.',
  'error.pushNotRegistered': 'Für dieses Gerät ist kein Push eingerichtet.',
  'error.e2eRequired': 'Nur über den verschlüsselten Kanal (POST /api/e2e).',
  'error.moduleUnknown': (p: { id: string }) => `Unbekanntes Modul ${p.id}.`,
  'error.settingLocked': (p: { id: string }) =>
    `${p.id} ist im Helm-Chart abgeschaltet und lässt sich nur dort einschalten.`,
  'error.notificationsBoolean': 'notifications muss true oder false sein.',
  'error.silenceHours': (p: { hours: string }) => `Stummschalten geht für ${p.hours} Stunden.`,
  'error.maintenanceHours': (p: { hours: string }) => `Ein Wartungsfenster dauert ${p.hours} Stunden.`,
  'error.silenceLimit': 'Zu viele stummgeschaltete Probleme.',
  'error.acceptLocked':
    'Schwachstellen als nicht zutreffend zu markieren ist in dieser Installation abgeschaltet (vulnerabilities.allowAccept).',
  'error.vulnerabilitiesOff': 'Das Modul Bekannte Schwachstellen ist aus.',
  'error.argocdOff': 'Das Modul Argo CD ist aus.',
  'error.rollbackTarget': 'Namespace, App und eine Historien-Id (ganze Zahl) werden gebraucht.',
  'error.rollbackRateLimited': 'Diese App wurde gerade erst zurückgerollt. Höchstens einmal in 5 Minuten.',
  'error.rollbackAppNotFound': 'Diese Argo-CD-App gibt es nicht.',
  'error.ROLLBACK_AUTOMATED':
    'Die App hat automatischen Sync. Argo CD würde sofort wieder auf Git synchronisieren, daher kein Zurückrollen.',
  'error.ROLLBACK_MULTI_SOURCE': 'Die App hat mehrere Quellen (spec.sources). Zurückrollen geht nur bei einer Quelle.',
  'error.ROLLBACK_NO_SOURCE': 'Die App hat keine Quelle (spec.source).',
  'error.ROLLBACK_RUNNING': 'Für die App läuft gerade eine Operation. Bitte warten, bis sie fertig ist.',
  'error.ROLLBACK_HISTORY_NOT_FOUND': 'Diesen Stand gibt es in der Historie der App nicht.',
  'error.ROLLBACK_REVISION': 'Die Revision dieses Stands sieht nicht wie ein Commit oder eine Chart-Version aus.',
  'error.ROLLBACK_CURRENT': 'Dieser Stand ist schon ausgerollt.',
  'error.ROLLBACK_OTHER_SOURCE':
    'Dieser Stand kam aus einer anderen Quelle als der aktuellen der App. Kubernanny rollt nie auf ein anderes Repository zurück.',
  'error.acceptDays': (p: { days: string }) => `Markieren geht für ${p.days} Tage.`,
  'error.acceptReason': 'Die Begründung muss Text sein.',
  'error.acceptLimit': 'Zu viele als nicht zutreffend markierte Schwachstellen.',
  'error.acceptTarget': 'Komponente oder Schwachstelle fehlt oder ist ungültig.',
  'error.advisoryNotFound': 'Diese Schwachstelle ist für diese Komponente gerade nicht gemeldet.',
  'error.clockSkew': 'Die Uhr des Geräts weicht zu stark ab.',
  'error.deviceUnknown': 'Dieses Gerät ist nicht (mehr) gekoppelt.',
  'error.unknownPath': 'Unbekannter Pfad.',
  'error.pairingUnavailable':
    'Der Agent kann Schlüssel nicht speichern (RBAC für die Secrets kubernanny-identity und kubernanny-devices prüfen).',
  'error.pairingCodeInvalid': 'Code falsch, abgelaufen oder schon benutzt.',
  'error.pairingRateLimited':
    'Zu viele falsche Pairing-Codes in kurzer Zeit. Code prüfen und in ein paar Minuten nochmal versuchen.',
  'error.deviceNotSaved': 'Gerät konnte nicht gespeichert werden.',
  'error.internal': 'Der Agent konnte die Anfrage intern nicht ausführen. Bitte gleich nochmal versuchen.',
  'agent.unreachable.title': 'Kubernanny kann den Cluster nicht lesen',
  'agent.unreachable.cause': (p: { error: string }) =>
    `Der API-Server antwortet dem Agent seit mehreren Läufen nicht: ${p.error}. Die angezeigten Daten sind vom letzten erfolgreichen Lauf.`,
  'device.defaultName': 'Gerät',

  // ---------- notifications ----------
  'push.minimal.critical': (p: { n: number }) => `${p.n} kritisch`,
  'push.minimal.warnings': (p: { n: number }) => `${p.n} Warnung${p.n > 1 ? 'en' : ''}`,
  'push.minimal.resolved': (p: { n: number }) => `${p.n} behoben`,
  'push.minimal.titleResolved': (p: { cluster: string }) => `${p.cluster}: Problem behoben`,
  'push.minimal.titleNew': (p: { cluster: string }) => `${p.cluster}: Neue Probleme`,
  'push.minimal.body': (p: { parts: string[] }) => `${p.parts.join(', ')}. Details in Kubernanny.`,
  'push.resolvedLine': (p: { title: string }) => `✅ behoben: ${p.title}`,
  'push.more': (p: { n: number }) => `… und ${p.n} weitere`,
  'push.title.resolved': (p: { cluster: string; n: number }) =>
    `${p.cluster}: ${p.n === 1 ? 'Problem behoben' : `${p.n} Probleme behoben`}`,
  'push.title.many': (p: { cluster: string; n: number }) => `${p.cluster}: ${p.n} Probleme`,
  'push.test.title': (p: { cluster: string }) => `${p.cluster}: Testnachricht`,
  'push.test.body': 'Kubernanny kann dich erreichen.',
  'push.deadman.title': (p: { cluster: string }) => `${p.cluster}: Kubernanny schweigt`,
  'push.deadman.body': (p: { minutes: number }) =>
    `Kubernanny meldet sich seit ${p.minutes} Min. nicht. Cluster oder Agent prüfen.`,
  'push.deadman.backTitle': (p: { cluster: string }) => `${p.cluster}: Kubernanny ist wieder erreichbar`,
  'push.deadman.backBody': (p: { minutes: number }) => `War ${p.minutes} Min. weg.`,
  'push.security.title': (p: { cluster: string }) => `${p.cluster}: sicherheitsrelevante Änderung`,
  'push.security.notificationsOff': (p: { by: string }) => `${p.by} hat die Benachrichtigungen ausgeschaltet.`,
  'push.security.moduleOff': (p: { by: string; id: string }) => `${p.by} hat das Modul ${p.id} ausgeschaltet.`,
  'push.security.moduleOn': (p: { by: string; id: string }) =>
    `${p.by} hat das Modul ${p.id} eingeschaltet. Es sendet Daten aus dem Cluster.`,
  'push.security.actionOff': (p: { by: string; id: string }) => `${p.by} hat die Aktion ${p.id} ausgeschaltet.`,
  'push.security.maintenance': (p: { by: string; hours: number }) =>
    `${p.by} hat ein Wartungsfenster für ${p.hours} Stunde${p.hours === 1 ? '' : 'n'} gestartet.`,
  'push.security.deviceRevoked': (p: { by: string; device: string }) => `${p.by} hat das Gerät ${p.device} entfernt.`,
  'push.security.devicePaired': (p: { by: string }) => `Ein neues Gerät wurde gekoppelt: ${p.by}.`,
  'push.security.advisoryAccepted': (p: { by: string; advisory: string; component: string; days: number }) =>
    `${p.by} hat ${p.advisory} bei ${p.component} für ${p.days} Tage als nicht zutreffend markiert.`,
  'push.security.silenced': (p: { by: string; issue: string; hours: number }) =>
    `${p.by} hat das kritische Problem ${p.issue} für ${p.hours} Stunde${p.hours === 1 ? '' : 'n'} stummgeschaltet.`,
  'push.security.rolledBack': (p: { by: string; app: string; from: string; to: string }) =>
    `${p.by} hat die Argo-CD-App ${p.app} von ${p.from} auf ${p.to} zurückgerollt.`,
  'push.security.minimal':
    'Ein gekoppeltes Gerät hat eine sicherheitsrelevante Einstellung geändert. Details im Audit-Log des Agents.',
  'push.security.advice':
    'Warst du das nicht? Entferne das Gerät von einem anderen gekoppelten Gerät aus (Gekoppelte Geräte) und prüfe die Einstellungen.',
  'digest.title': (p: { cluster: string }) => `${p.cluster}: Wochenbericht`,
  'digest.partial': (p: { age: string }) => ` (seit ${p.age}, so lange läuft der Agent)`,
  'digest.none': (p: { partial: string }) => `Keine Probleme in den letzten 7 Tagen${p.partial}.`,
  'digest.summary': (p: { n: number; partial: string; critical: number; open: number }) =>
    `${p.n} ${p.n === 1 ? 'Problem' : 'Probleme'} in den letzten 7 Tagen${p.partial}, davon ${p.critical} kritisch. Jetzt offen: ${p.open}.`,
  'digest.longest': 'Am längsten:',
  'digest.episode': (p: { title: string; duration: string }) => `${p.title} (${p.duration})`,
  'digest.episodeOpen': (p: { title: string; duration: string }) => `${p.title} (${p.duration}, noch offen)`,
  'digest.episodeFlapping': (p: { title: string; duration: string; n: number }) =>
    `${p.title} (flattert: ${p.n}-mal in ${p.duration})`,

  // ---------- Betriebssystem der Nodes (Supportende) ----------
  'module.os-support.name': 'Betriebssystem der Nodes',
  'module.os-support.description': 'Ob das Betriebssystem jedes Nodes noch Sicherheitsupdates bekommt.',
  'osSupport.ended.title': (p: { os: string }) => `${p.os} bekommt keine Updates mehr`,
  'osSupport.ending.title': (p: { os: string; age: string }) => `${p.os}: Updates enden in ${p.age}`,
  'osSupport.cause.nodes': (p: { nodes: string; more: number }) =>
    `Betroffen: ${p.nodes}${p.more > 0 ? ` und ${p.more} weitere` : ''}.`,
  'osSupport.cause.ended': (p: { date: string }) =>
    `Seit dem ${deDate(p.date)} gibt es dafür keine kostenlosen Sicherheitsupdates mehr.`,
  'osSupport.cause.ending': (p: { date: string }) =>
    `Kostenlose Sicherheitsupdates gibt es dafür nur noch bis zum ${deDate(p.date)}.`,
  'osSupport.cause.next': (p: { next: string }) =>
    `Stelle die Nodes nacheinander auf eine gepflegte Version um, z. B. ${p.next}: Node leeren, aktualisieren oder neu aufsetzen, wieder freigeben.`,
  'osSupport.cause.newer':
    'Stelle die Nodes nacheinander auf eine gepflegte Version um: Node leeren, aktualisieren oder neu aufsetzen, wieder freigeben.',
  'osSupport.cause.extended': (p: { date: string }) =>
    `Mit erweitertem Support des Herstellers gibt es Updates bis zum ${deDate(p.date)}. Hast du ihn, kannst du das Problem stummschalten.`,
  'osSupport.stat.eol': (p: { os: string }) => `${p.os}, Updates bis`,
  'osSupport.stat.unknown': 'Nicht beurteilbar',
  'osSupport.date': (p: { date: string }) => deDate(p.date),
  'osSupport.summary.ok': (p: { date: string }) => `Updates mindestens bis ${deDate(p.date)}`,
  'osSupport.summary.unknown': 'Betriebssystem nicht in der eingebauten Liste',

  // ---------- Kubernetes support (end of life) ----------
  'module.kubernetes-support.name': 'Kubernetes-Version',
  'module.kubernetes-support.description': 'Ob die Kubernetes-Version noch Sicherheitsupdates bekommt.',
  'kubernetesSupport.ended.title': (p: { version: string }) => `Kubernetes ${p.version} bekommt keine Updates mehr`,
  'kubernetesSupport.ending.title': (p: { version: string; age: string }) =>
    `Kubernetes ${p.version}: Support endet in ${p.age}`,
  'kubernetesSupport.cause.ended': (p: { version: string; date: string }) =>
    `Das Kubernetes-Projekt pflegt ${p.version} seit dem ${deDate(p.date)} nicht mehr, auch Sicherheitslücken werden nicht mehr geschlossen.`,
  'kubernetesSupport.cause.endedLongAgo': (p: { version: string }) =>
    `Das Kubernetes-Projekt pflegt ${p.version} schon lange nicht mehr, auch Sicherheitslücken werden nicht mehr geschlossen.`,
  'kubernetesSupport.cause.ending': (p: { version: string; date: string }) =>
    `Das Kubernetes-Projekt pflegt ${p.version} nur noch bis zum ${deDate(p.date)}.`,
  'kubernetesSupport.cause.next': (p: { next: string }) =>
    `Aktualisiere auf ${p.next} oder neuer, eine Minor-Version nach der anderen.`,
  'kubernetesSupport.cause.newer': 'Aktualisiere auf eine neuere Minor-Version, eine nach der anderen.',
  'kubernetesSupport.cause.guide': (p: { guide: string }) => `Anleitung: ${p.guide}`,
  'kubernetesSupport.stat.eol': 'Gepflegt bis',
  'kubernetesSupport.stat.newest': 'Neueste bekannte Version',
  'kubernetesSupport.date': (p: { date: string }) => deDate(p.date),
  'kubernetesSupport.summary.ok': (p: { date: string }) => `Gepflegt bis ${deDate(p.date)}`,
  'kubernetesSupport.summary.unknown': (p: { version: string }) => `${p.version} ist neuer als die eingebaute Liste`,
  'kubernetesSupport.summary.noVersion': 'Version nicht lesbar',
  'kubernetesSupport.deprecated.title': (p: { n: number; release: string }) =>
    p.n === 1
      ? `Eine genutzte API fehlt ab Kubernetes ${p.release}`
      : `${p.n} genutzte APIs fehlen ab Kubernetes ${p.release}`,
  'kubernetesSupport.deprecated.cause': (p: { apis: string; release: string }) =>
    `Seit dem letzten Start des API-Servers wurde nach ${p.apis} gefragt; ${p.release} entfernt sie. Was danach fragt (ein Chart, ein Operator, ein Skript), nennt das Audit-Log des API-Servers. Erst umstellen, dann aktualisieren.`,
  'kubernetesSupport.stat.deprecated': 'Veraltete APIs in Gebrauch',

  // ---------- Gatus, Uptime Kuma ----------
  'uptime.stat.api': 'API',
  'uptime.stat.up': 'Erreichbar',
  'uptime.stat.down': 'Gestört',
  'uptime.stat.other': 'Ohne Ergebnis',
  'uptime.summary.ok': (p: { n: number }) => `${n1(p.n, 'Endpunkt', 'Endpunkte')} erreichbar`,
  'gatus.down.title': (p: { group: string; n: number }) =>
    `Gatus-Gruppe ${p.group}: ${n1(p.n, 'Endpunkt', 'Endpunkte')} gestört`,
  'gatus.down.titleUngrouped': (p: { n: number }) => `Gatus: ${n1(p.n, 'Endpunkt', 'Endpunkte')} gestört`,
  'gatus.down.cause': (p: { endpoints: string[]; error?: string; condition?: string }) =>
    `Laut Gatus schlägt die letzte Prüfung fehl: ${p.endpoints.join(', ')}.${p.error ? ` Gatus meldet: ${p.error}` : p.condition ? ` Nicht erfüllt: ${p.condition}` : ''}`,
  'gatus.protected': 'mit Anmeldung geschützt',
  'gatus.summary.protected': 'API verlangt eine Anmeldung, nur die Pods werden geprüft',
  'uptimeKuma.down.title': (p: { group: string; n: number }) =>
    `Uptime Kuma, ${p.group}: ${n1(p.n, 'Monitor', 'Monitore')} down`,
  'uptimeKuma.down.cause': (p: { monitors: string[] }) =>
    `Laut Uptime Kuma ist der letzte Heartbeat fehlgeschlagen: ${p.monitors.join(', ')}.`,
  'uptimeKuma.summary.ok': (p: { n: number }) => `${n1(p.n, 'Monitor', 'Monitore')} erreichbar`,
  'uptimeKuma.stat.statusPage': 'Statusseite',
  'uptimeKuma.stat.notConfigured': 'nicht eingerichtet (UPTIME_KUMA_STATUS_PAGE)',

  // ---------- Rook Ceph ----------
  'rookCeph.health.warnTitle': (p: { name: string }) => `Ceph ${p.name}: HEALTH_WARN`,
  'rookCeph.health.errTitle': (p: { name: string }) => `Ceph ${p.name}: HEALTH_ERR`,
  'rookCeph.health.cause': (p: { details: string[]; more: number }) =>
    `Ceph meldet: ${p.details.join('; ')}${p.more ? ` (und ${p.more} weitere)` : ''}. Details: ceph health detail in der Toolbox.`,
  'rookCeph.health.noDetails': 'Ceph meldet ein Problem ohne Einzelheiten. Details: ceph health detail in der Toolbox.',
  'rookCeph.capacity.title': (p: { name: string; pct: number }) => `Ceph ${p.name} zu ${p.pct} % voll`,
  'rookCeph.capacity.cause': (p: { free: string }) =>
    `Noch ${p.free} frei (roh). OSDs füllen sich ungleich: Ceph warnt pro OSD ab 85 % (nearfull) und stoppt Schreibzugriffe ab 95 % (full). Platten hinzufügen oder Daten löschen.`,
  'rookCeph.operator.title': (p: { name: string }) => `Rook kann Ceph ${p.name} nicht verwalten`,
  'rookCeph.operator.cause':
    'Der Rook-Operator meldet einen Fehler beim Abgleich des CephCluster. Die Logs des Operators nennen den Grund.',
  'rookCeph.stale.title': (p: { name: string }) => `Zustand von Ceph ${p.name} veraltet`,
  'rookCeph.stale.cause':
    'Rook hat den Zustand seit über 15 Minuten nicht aktualisiert (sonst jede Minute). Läuft der Operator, und erreicht er die Monitore?',
  'rookCeph.stat.clusters': 'Ceph-Cluster',
  'rookCeph.stat.used': 'Belegt (roh)',
  'rookCeph.summary.ok': (p: { n: number }) => (p.n === 1 ? 'Ceph gesund' : `${p.n} Ceph-Cluster gesund`),

  // ---------- Ingress-Controller (Traefik, ingress-nginx) ----------
  'ingress.errors.title': (p: { route: string; pct: number }) => `${p.route}: ${p.pct} % Serverfehler`,
  'ingress.errors.counts': (p: { errors: number; requests: number }) =>
    `${p.errors} von ${p.requests} Anfragen in den letzten 15 Minuten endeten mit 5xx.`,
  'ingress.code.500': 'Meist 500: ein Fehler in der App selbst, ihre Logs zeigen ihn.',
  'ingress.code.502':
    'Meist 502: Der Ingress bekam vom Backend keine gültige Antwort, typischerweise weil ein Pod gerade nicht erreichbar war (Neustart, nicht bereit, Verbindung abgebrochen). In den Logs der App steht das oft nicht.',
  'ingress.code.503': 'Meist 503: kein bereiter Pod hinter dem Service, oder die App meldet selbst Überlast.',
  'ingress.code.504':
    'Meist 504: Das Backend hat nicht rechtzeitig geantwortet, langsame Anfragen oder ein überlasteter Pod.',
  'ingress.code.other': 'Meist ist das Backend dahinter nicht bereit oder stürzt ab.',
  'ingress.backend.none': (p: { service: string }) => `Hinter Service ${p.service} läuft gerade kein Pod.`,
  'ingress.backend.restarting': (p: { n: number; reason: string }) =>
    `Das Backend hat in diesen 15 Minuten ${p.n === 1 ? 'einmal' : `${p.n}-mal`} neu gestartet (${p.reason}).`,
  'ingress.backend.notReady': (p: { ready: number; total: number }) =>
    `Bereit sind nur ${p.ready} von ${p.total} Pods des Backends.`,
  'ingress.fact.percent': (p: { n: number }) => `${p.n.toLocaleString('de-DE')} %`,
  'ingress.fact.seconds': (p: { n: number }) => `${p.n.toLocaleString('de-DE')} s`,
  'ingress.fact.ms': (p: { n: number }) => `${p.n.toLocaleString('de-DE')} ms`,
  'ingress.backend.healthy':
    'Die Pods des Backends sind bereit und haben nicht neu gestartet: Der Fehler kommt eher aus der App oder ihren Abhängigkeiten.',
  'ingress.fact.codes': 'Statuscodes',
  'ingress.fact.recent': 'Letzte 5 Minuten',
  'ingress.fact.p95': 'Antwortzeit (p95)',
  'ingress.fact.backend': 'Backend',
  'ingress.fact.backendValue': (p: { name: string; ready: number; total: number }) =>
    `${p.name}, ${p.ready}/${p.total} bereit`,
  'ingress.fact.restarts': 'Neustarts (15 min)',
  'ingress.stat.routes': 'Routen',
  'ingress.stat.busy': 'Mit Verkehr (15 min)',
  'ingress.stat.failing': 'Mit vielen Fehlern',
  'ingress.stat.errorRates': 'Fehlerquoten',
  'ingress.noPrometheus': 'brauchen Prometheus',
  'ingress.summary.noPrometheus': 'Ohne Prometheus nur die Pods geprüft',
  'ingress.summary.ok': (p: { n: number }) => `${n1(p.n, 'Route', 'Routen')} ohne auffällige Fehler`,

  // ---------- Richtlinien (Kyverno, Gatekeeper) ----------
  'policy.violations.title': (p: { policy: string; n: number }) =>
    `Richtlinie ${p.policy}: ${n1(p.n, 'Verstoß', 'Verstöße')}`,
  'policy.errors.title': (p: { policy: string; n: number }) =>
    `Richtlinie ${p.policy} kann nicht prüfen (${n1(p.n, 'Fehler', 'Fehler')})`,
  'policy.violations.fail': (p: { n: number }) => `${n1(p.n, 'Ressource verstößt', 'Ressourcen verstoßen')} dagegen.`,
  'policy.violations.error': (p: { n: number }) =>
    `Bei ${n1(p.n, 'Ressource', 'Ressourcen')} konnte die Regel nicht ausgewertet werden.`,
  'policy.stat.policies': 'Richtlinien',
  'policy.stat.enforced': 'Blockierend',
  'policy.stat.violating': 'Mit Verstößen',
  'policy.summary.violations': (p: { n: number }) => `${n1(p.n, 'Richtlinie', 'Richtlinien')} mit Verstößen`,
  'policy.summary.ok': (p: { n: number }) => `${n1(p.n, 'Richtlinie', 'Richtlinien')}, keine Verstöße`,

  // ---------- Trivy Operator ----------
  'trivy.noCrd': 'Trivy Operator läuft, aber die Ressource VulnerabilityReport fehlt (CRDs nicht installiert?)',
  'trivy.title': (p: { kind: string; name: string; namespace: string; n: number }) =>
    `${p.name} (${p.namespace}): ${n1(p.n, 'bekannte Schwachstelle', 'bekannte Schwachstellen')}`,
  'trivy.fixed': (p: { packages: string[] }) =>
    `Behoben in neueren Paketversionen: ${p.packages.join(', ')}. Image neu bauen oder ein neueres verwenden.`,
  'trivy.fixedSome': (p: { packages: string[] }) =>
    `Teils behoben in neueren Paketversionen: ${p.packages.join(', ')}; für die übrigen gibt es noch kein Update.`,
  'trivy.scanned': (p: { images: string[]; age: string }) =>
    `Von Trivy Operator geprüft vor ${p.age}: ${p.images.join(', ')}.`,
  'trivy.stat.workloads': 'Geprüfte Workloads',
  'trivy.stat.stale': 'Alte Berichte übergangen',
  'trivy.stat.unmatched': 'Berichte ohne Workload',
  'trivy.summary.none': (p: { n: number }) =>
    `Keine bekannten Schwachstellen in ${n1(p.n, 'geprüftem Workload', 'geprüften Workloads')}`,
  'trivy.summary.affected': (p: { n: number }) => `${n1(p.n, 'Workload', 'Workloads')} mit bekannten Schwachstellen`,
  'kyverno.errors.enforced': (p: { n: number }) =>
    `Bei ${n1(p.n, 'Ressource', 'Ressourcen')} konnte Kyverno die Regel nicht auswerten. Die Richtlinie steht auf Enforce: was sie blockieren soll, wird je nach failurePolicy nicht geprüft oder ganz abgewiesen.`,
  'kyverno.notReady.title': (p: { policy: string }) => `Richtlinie ${p.policy} nicht bereit`,
  'kyverno.notReady.cause':
    'Kyverno meldet die Richtlinie als nicht bereit, obwohl sie auf Enforce steht: sie blockiert gerade nichts.',
  'gatekeeper.errors.title': (p: { constraint: string }) => `Constraint ${p.constraint} arbeitet nicht`,
  'gatekeeper.errors.cause': (p: { message: string }) =>
    `Gatekeeper meldet einen Fehler für diese blockierende Constraint oder ihr Template: ${p.message}`,
  'gatekeeper.violations.deny':
    'Gefunden vom Audit; neue Verstöße blockiert Gatekeeper, bestehende Ressourcen bleiben.',
  'gatekeeper.violations.audit': 'Gefunden vom Audit; die Constraint meldet nur (dryrun oder warn).',
  'gatekeeper.stat.templates': 'Templates',
  'gatekeeper.stat.constraints': 'Constraints',
  'gatekeeper.stat.violations': 'Verstöße',

  // ---------- Uhren der Nodes ----------
  'explain.nodes':
    'Liest den Zustand jedes Nodes aus der Kubernetes-API (Ready, Druck-Conditions, abgesperrt), RAM aus metrics-server und die Root-Platte über node-exporter in Prometheus. RAM ab 90 % Warnung, ab 97 % kritisch; Platte ab 85 % und 95 %. Ein abgesperrter Node, der neu startet (kured), ist nur eine Warnung.',
  'explain.nodeClocks':
    'Abweichung der Uhr jedes Nodes von seiner Zeitquelle, von node-exporter über Prometheus. Ab 0,5 s Warnung, ab 5 s kritisch; dazu eine Warnung, wenn der Kernel die Uhr seit 5 Minuten als nicht synchronisiert meldet.',
  'explain.etcd':
    'Prüft die etcd-Pods in kube-system: fällt ein Mitglied aus, ist das eine Warnung, fehlt das Quorum, ist es kritisch. Auf RKE2 und k3s zusätzlich die etcd-Snapshots: keiner, fehlgeschlagen, älter als 26 h oder nur auf den Nodes statt auch in S3.',
  'explain.apiserver':
    'Liest das Zertifikat, das der API-Server beim Verbindungsaufbau zeigt. Läuft es in 30 Tagen ab, ist das eine Warnung, in 7 Tagen kritisch. Scheduler und Controller-Manager erneuern alle paar Sekunden je eine Lease in kube-system; bleibt das 5 Minuten aus und arbeitet auch nichts mehr, ist das kritisch. Dazu fremde APIs, die 5 Minuten nicht antworten, und Namespaces, die länger als 15 Minuten gelöscht werden.',
  'explain.kubernetesSupport':
    'Vergleicht die Kubernetes-Minor-Version mit einer eingebauten Tabelle der Supportenden von kubernetes.io. Ab 60 Tagen vor dem Ende Warnung. Mit Prometheus zusätzlich veraltete APIs, die noch abgefragt werden und mit dem nächsten Upgrade wegfallen.',
  'explain.osSupport':
    'Vergleicht das Betriebssystem, das jeder Node der Kubernetes-API meldet, mit einer eingebauten Tabelle der Supportenden von endoflife.date. Ab 60 Tagen vor dem Ende Warnung. Es zählt das Ende der kostenlosen Sicherheitsupdates; ob du erweiterten Support gebucht hast, sieht der Agent nicht.',
  'explain.pods':
    'Aus den Pods und Workloads der Kubernetes-API, ohne Prometheus: Container in CrashLoopBackOff oder mit Image-Fehler (kritisch), Pods länger als 10 Minuten Pending, Workloads ohne bereite Replika, fehlgeschlagene, hängende oder ausbleibende Jobs, Container mit immer neuen Neustarts. Eine Absturzschleife zählt, bis der Container durchläuft, und neue Pods haben 5 Minuten zum Starten. Mehrere Pods eines Workloads sind ein Problem.',
  'explain.pdb':
    'Ein PodDisruptionBudget, das null Unterbrechungen erlaubt, obwohl alle Pods gesund sind: Ein Drain (kured, Upgrade) kann den Pod nicht verdrängen und wartet.',
  'explain.hpa':
    'Liest die Conditions jedes HorizontalPodAutoscalers: keine Metriken seit 3 Minuten, kann nicht skalieren, oder läuft am Maximum.',
  'explain.volumes':
    'PVCs aus der Kubernetes-API: Lost ist kritisch, länger als 5 Minuten Pending eine Warnung. Der Füllstand kommt vom kubelet über Prometheus: ab 85 % Warnung, ab 95 % kritisch.',
  'explain.standardAlerts':
    'Die allgemein gültigen Alerts der Community-Regelwerke (etcd, Kubernetes, node-exporter, CoreDNS, Prometheus), mit denselben Abfragen und Schwellen wie in kube-prometheus-stack, gegen dein Prometheus. Die Bedingung muss über das ganze Zeitfenster der Regel gelten, ein kurzer Ausschlag alarmiert nicht.',
  'explain.security':
    'Aus den Pod-Spezifikationen, ohne zusätzliche Rechte: privilegierte Container sind eine Warnung; Host-Zugriff, root, fehlendes Speicherlimit und Image ohne festen Tag sind Hinweise. Ein Hinweis lässt sich am Workload per Annotation begründet akzeptieren.',
  'explain.vulnerabilities':
    'Vergleicht die Version von Kubernetes und 19 erkannten Komponenten mit OSV.dev. Kritisch nur bei einer kritischen Lücke mit verfügbarem Fix an einer Komponente, die über einen Ingress erreichbar ist. Eigene Images sieht das nicht, dafür gibt es Trivy Operator.',
  'explain.imageUpdates':
    'Fragt die Registry nach neueren Tags erkannter Komponenten mit einfachem Versions-Tag. Immer nur ein Hinweis.',
  'explain.longhorn':
    'Liest Longhorns eigene Objekte: ein degradiertes Volume ist eine Warnung, ein ausgefallenes kritisch, dazu Nodes, freier Platz (unter 15 % Warnung, unter 5 % kritisch), das Backup-Ziel und Alter und Fehler der Backups (ab 26 h).',
  'explain.certManager':
    'Liest die Certificates von cert-manager: abgelaufen ist kritisch, nicht bereit eine Warnung. Ablauf in 14 Tagen ist eine Warnung, in 3 Tagen kritisch, sobald die geplante Erneuerung überfällig ist: Dann schlägt sie fehl.',
  'explain.argocd':
    'Liest die Applications von Argo CD: Degraded oder Missing und fehlgeschlagene Syncs sind kritisch; eine automatische App, die nicht synchron ist, eine Warnung. Eine manuelle App mit wartender Änderung ist kein Problem, sondern "bereit zum Sync".',
  'explain.backupCheck':
    'Prüft, ob sich ein CloudNativePG-Backup wirklich zurückspielen lässt: regelmäßig ein Blick in den Objektspeicher (sind Backups da, wie alt), seltener eine echte Wiederherstellung in einen Sandbox-Namespace (startet die Datenbank, hat sie Tabellen). Danach wird alles wieder gelöscht. Prototyp, standardmäßig aus; pro Datenbank einstellbar.',
  'explain.cnpg':
    'Liest die Cluster von CloudNativePG: keine bereite Instanz ist kritisch, WAL-Archivierung gestört ebenfalls (der Primary füllt sonst seine Platte), das letzte Backup älter als 26 h eine Warnung, älter als 52 h kritisch (bei seltenerem Zeitplan: sein Abstand plus 2 h).',
  'explain.prometheus': 'Scrape-Ziele, die Prometheus als down meldet (up == 0), pro Job.',
  'explain.alertmanager':
    'Deine eigenen Alerts aus Alertmanager, aktiv, nicht stummgeschaltet: severity=critical wird kritisch, warning eine Warnung. Stummschalten in Alertmanager wirkt auch hier.',
  'explain.grafana': 'Fragt Grafanas /api/health: meldet es die Datenbank nicht als ok, ist das eine Warnung.',
  'explain.loki': 'Fragt Lokis /ready: antwortet es nicht mit ready, ist das eine Warnung.',
  'explain.kured':
    'Hält ein Node die Neustart-Sperre von kured länger als 2 Stunden, startet kein anderer Node neu und Sicherheitsupdates warten.',
  'explain.systemUpgrade': 'Ein Plan des System Upgrade Controllers, der seine Version nicht auflösen kann.',
  'explain.velero':
    'Pro Velero-Schedule das neueste Backup: fehlgeschlagen ist kritisch, teilweise fehlgeschlagen oder älter als 26 h eine Warnung (bei seltenerem Zeitplan: sein Abstand plus 2 h).',
  'explain.reconciled':
    'Liest die Objekte des Operators (Flux, External Secrets, Infisical): steht ihre Ready-Condition auf False, ist das eine Warnung mit der Meldung des Controllers.',
  'explain.gatus':
    'Liest die Endpunkte von Gatus: ist das neueste Ergebnis fehlgeschlagen, ist das eine Warnung pro Gatus-Gruppe.',
  'explain.uptimeKuma': 'Liest eine veröffentlichte Statusseite von Uptime Kuma: Monitore, die gerade down sind.',
  'explain.rookCeph':
    'Cephs eigener Zustand: HEALTH_WARN ist eine Warnung, HEALTH_ERR kritisch; Rohbelegung ab 75 % Warnung, ab 85 % kritisch.',
  'explain.ingress':
    'Anteil der Antworten mit 5xx pro Route in den letzten 15 Minuten, aus den Zählern deines Ingress-Controllers in deinem Prometheus. Erst ab 200 Anfragen und 10 Fehlern, damit ein ruhiger Dienst nicht alarmiert; über 5 % Warnung, über 25 % kritisch.',
  'explain.policies':
    'Verstöße gegen Kyverno- oder Gatekeeper-Richtlinien sind Hinweise. Eine Warnung nur, wenn eine erzwingende Richtlinie Fehler meldet oder nicht bereit ist.',
  'explain.trivy':
    'Liest die VulnerabilityReports von Trivy Operator, nichts verlässt den Cluster. Kritisch bei einer kritischen Lücke mit Fix an einem Workload, der über einen Ingress erreichbar ist.',
  'explain.metricsServer': 'Zustand von metrics-server. Ohne ihn gibt es keine CPU- und RAM-Werte für Nodes und Pods.',
  'explain.component':
    'Für eine erkannte Komponente ohne eigene Tiefenprüfung: ob ihre Workloads bereit sind und ob Pods abstürzen, aus der Kubernetes-API.',
  'error.logsContextOff': 'Logs am Problem sind ausgeschaltet (Helm logs.context oder die Aktion Logs).',
  'error.logsBrowseOff': 'Logs durchsuchen ist ausgeschaltet (Helm logs.browse oder die Aktion Logs).',
  'dashboards.otherSource': (p: { type: string }) =>
    `Liest aus einer Datenquelle, die die App nicht zeigen kann (${p.type}).`,
  'error.dashboardsOff':
    'Dashboards sind ausgeschaltet (Helm dashboards.enabled), oder es wurde kein Grafana gefunden.',
  'error.grafanaDenied':
    'Grafana verweigert den Zugriff. Prüf den Token im Secret (Helm dashboards.existingSecret): Er braucht die Rolle Viewer.',
  'error.grafanaFailed': 'Grafana antwortet nicht wie erwartet. Prüf die Adresse (Helm dashboards.url).',
  'upgrade.release.title': (p: { next: string }) => `Kubernetes ${p.next} ist veröffentlicht`,
  'upgrade.release.ok': (p: { eol: string }) => `Unterstützt bis ${p.eol}.`,
  'upgrade.release.unknown':
    'Die eingebaute Tabelle kennt diese Version noch nicht. Ob sie veröffentlicht ist, steht auf kubernetes.io/releases.',
  'upgrade.release.bad': (p: { next: string }) => `Kubernetes ${p.next} ist schon ohne Support`,
  'upgrade.release.old': (p: { eol: string; after: string }) =>
    `Seit ${p.eol} gibt es keine Updates mehr. Plane gleich den nächsten Schritt auf ${p.after} mit ein: Es geht nur eine Minor-Version auf einmal.`,
  'upgrade.components.title': (p: { next: string }) => `Komponenten unterstützen ${p.next}`,
  'upgrade.components.bad': (p: { next: string }) => `Komponenten unterstützen ${p.next} nicht`,
  'upgrade.components.no': (p: { n: number }) =>
    `${p.n} ${p.n === 1 ? 'Komponente führt' : 'Komponenten führen'} diese Version nicht als unterstützt: erst aktualisieren, dann Kubernetes.`,
  'upgrade.components.partly': (p: { tested: number; unknown: number }) =>
    [
      p.tested > 0 ? `${p.tested} nur getestet, nicht offiziell unterstützt` : null,
      p.unknown > 0 ? `${p.unknown} ohne Angabe für diese Version, bitte in der Doku nachsehen` : null,
    ]
      .filter(Boolean)
      .join('; ') + '.',
  'upgrade.components.ok': (p: { n: number }) =>
    `${p.n === 1 ? 'Die erkannte Komponente unterstützt' : `Alle ${p.n} erkannten Komponenten unterstützen`} diese Version laut Herstellerangabe.`,
  'upgrade.apis.unknownTitle': 'Entfernte APIs: nicht prüfbar',
  'upgrade.apis.noProm':
    'Ohne Prometheus sieht Kubernanny nicht, welche APIs abgefragt werden. Prüfe deine Manifeste z. B. mit pluto.',
  'upgrade.apis.bad': 'Entfernte APIs in Gebrauch',
  'upgrade.skew.bad': 'Nodes auf verschiedenen Versionen',
  'upgrade.pdb.bad': 'Disruption Budget blockiert den Drain',
  'upgrade.local.bad': 'Daten nur auf einem Node',
  'upgrade.single.bad': 'Workloads fallen beim Drain kurz aus',
  'upgrade.capacity.bad': 'Zu wenig Platz zum Umziehen',
  'upgrade.storage.title': 'Speicher gesund, mit Platz für Repliken',
  'upgrade.storage.bad': 'Speicher nicht bereit für den Drain',
  'upgrade.storage.ok': 'Keine Probleme mit Longhorn oder Ceph: Repliken können beim Drain umziehen.',
  'upgrade.storage.found': (p: { n: number }) =>
    `${p.n} ${p.n === 1 ? 'Problem' : 'Probleme'} mit dem replizierten Speicher: Beim Drain müssen Repliken umziehen, dafür braucht es gesunde Volumes und freien Platz.`,
  'upgrade.etcd.bad': 'etcd hat Probleme',
  'upgrade.backups.bad': 'Backups überfällig',
  'upgrade.calm.bad': 'Kritische Probleme offen',
  'upgrade.apis.title': 'Keine entfernten APIs in Gebrauch',
  'upgrade.apis.ok': 'Prometheus meldet keine Abfragen an APIs, die mit dieser Version wegfallen.',
  'upgrade.skew.title': 'Alle Nodes auf derselben Version',
  'upgrade.skew.ok': 'Kein Node hängt hinterher.',
  'upgrade.skew.behind': (p: { n: number }) =>
    `${p.n} ${p.n === 1 ? 'Node läuft' : 'Nodes laufen'} noch auf einer älteren Version. Erst angleichen, Kubernetes geht nur eine Minor-Version auf einmal.`,
  'upgrade.pdb.title': 'Kein Disruption Budget blockiert den Drain',
  'upgrade.pdb.ok': 'Jeder Node lässt sich leeren.',
  'upgrade.pdb.blocking': (p: { n: number }) =>
    `${p.n} ${p.n === 1 ? 'Budget erlaubt' : 'Budgets erlauben'} keine Unterbrechung: Der Drain wartet, bis er aufgibt.`,
  'upgrade.local.title': 'Keine Daten nur auf einem Node',
  'upgrade.local.ok': 'Keine Volumes auf node-lokalem Speicher ohne Replik.',
  'upgrade.local.found': (p: { n: number }) =>
    `${p.n} ${p.n === 1 ? 'Volume liegt' : 'Volumes liegen'} nur auf einem Node: Solange der neu startet, ist ${p.n === 1 ? 'es' : 'sind sie'} nicht erreichbar.`,
  'upgrade.single.title': 'Workloads überstehen einen Drain',
  'upgrade.single.ok': 'Alles läuft auf mehr als einem Node.',
  'upgrade.single.found': (p: { n: number }) =>
    `${p.n} ${p.n === 1 ? 'Workload hat' : 'Workloads haben'} alle Pods auf einem Node: kurze Ausfälle, während er geleert wird.`,
  'upgrade.capacity.title': 'Platz zum Umziehen',
  'upgrade.capacity.ok': 'Die Pods jedes Nodes passen auf die übrigen.',
  'upgrade.capacity.tight': 'Die übrigen Nodes haben nicht genug Speicher für die reservierten Pods eines Nodes.',
  'upgrade.etcd.title': 'etcd gesund, mit frischem Snapshot',
  'upgrade.etcd.ok': 'Alle Mitglieder bereit, der letzte Snapshot ist aktuell.',
  'upgrade.backups.title': 'Backups aktuell',
  'upgrade.backups.ok': 'Keine Backups überfällig.',
  'upgrade.backups.old': (p: { n: number }) =>
    `${p.n} ${p.n === 1 ? 'Backup ist' : 'Backups sind'} überfällig oder fehlgeschlagen.`,
  'upgrade.calm.title': 'Keine kritischen Probleme offen',
  'upgrade.calm.ok': 'Der Cluster ist gerade gesund.',
  'upgrade.calm.broken': (p: { n: number }) =>
    `${p.n} ${p.n === 1 ? 'kritisches Problem ist' : 'kritische Probleme sind'} offen. Erst beheben, dann upgraden.`,
  'rightsizing.memNone': 'Kein Speicher reserviert: Der Scheduler weiß nicht, wie viel der Pod braucht.',
  'rightsizing.memHigh': (p: { pct: number }) =>
    `In 7 Tagen nie mehr als ${p.pct} % der Reservierung genutzt: Der Rest fehlt anderen Pods.`,
  'rightsizing.memLimit': (p: { pct: number }) =>
    `Spitze bei ${p.pct} % des Limits: Die nächste Spitze kann einen OOMKill auslösen.`,
  'rightsizing.cpuNone': 'Keine CPU reserviert: Unter Last bekommt der Pod, was übrig bleibt.',
  'rightsizing.cpuHigh': (p: { p95: string }) =>
    `95 % der Zeit unter ${p.p95}: Die Reservierung ist mehr als dreimal so hoch.`,
  'module.backupCheck.name': 'Backup-Prüfung',
  'module.backupCheck.description':
    'Prüft, ob sich CloudNativePG-Backups wirklich wiederherstellen lassen: liest den Backup-Katalog im Object Store und stellt die Datenbank regelmäßig in einem eigenen Namespace wieder her (Prototyp, in Helm einzuschalten).',
  'backupCheck.catalog.title': (p: { cluster: string }) => `Backup-Katalog von ${p.cluster} nicht in Ordnung`,
  'backupCheck.restore.failed': (p: { cluster: string }) => `Backup von ${p.cluster} lässt sich nicht wiederherstellen`,
  'backupCheck.restore.skipped': (p: { cluster: string }) => `Wiederherstellung von ${p.cluster} übersprungen`,
  'backupCheck.restore.refused': (p: { cluster: string }) => `Wiederherstellung von ${p.cluster} nicht möglich`,
  'backupCheck.restore.leftovers': (p: { cluster: string }) =>
    `Wiederherstellungsprobe von ${p.cluster} hat Reste hinterlassen`,
  'backupCheck.restore.old': (p: { cluster: string; age: string }) =>
    `Letzte erfolgreiche Wiederherstellung von ${p.cluster} vor ${p.age}`,
  'backupCheck.restore.oldCause': (p: { hours: number }) =>
    `Sie soll alle ${p.hours} h laufen. Prüfe das Zeitfenster, die Größengrenze und das Log des Agents.`,
  'backupCheck.restore.ok': (p: { cluster: string; age: string; minutes: number }) =>
    `Backup von ${p.cluster} vor ${p.age} wiederhergestellt (${p.minutes} min)`,
  'backupCheck.restore.okCause': (p: { tables: number }) =>
    `Die Datenbank ist gestartet und hatte ${p.tables} Tabellen. Alles wieder aufgeräumt.`,
  'backupCheck.cause': (p: { error: string }) => p.error,
  'backupCheck.never': 'noch nie',
  'backupCheck.notConfigured': 'nicht eingerichtet',
  'backupCheck.summary.notConfigured': 'In Helm mit backupCheck.enabled und Zielen einschalten.',
  'backupCheck.summary.ok': (p: { n: number }) =>
    p.n === 0
      ? 'Noch keine Wiederherstellung gelaufen.'
      : `${p.n} ${p.n === 1 ? 'Datenbank' : 'Datenbanken'} erfolgreich wiederhergestellt.`,
  'backupCheck.stat.state': 'Stand',
  'backupCheck.stat.targets': 'Datenbanken',
  'backupCheck.stat.restored': 'Wiederhergestellt',
  'backupCheck.details.title': 'Datenbanken',
  'backupCheck.details.restored': (p: { when: string; minutes: number; tables: number }) =>
    `Wiederhergestellt ${p.when}, ${p.minutes} min, ${p.tables} Tabellen`,
  'backupCheck.details.notRestored': 'Noch keine erfolgreiche Wiederherstellung',
  'backupCheck.details.newest': (p: { age: string; count: number }) =>
    `Neuestes Backup vor ${p.age}, ${p.count} im Speicher`,
  'backupCheck.details.noCatalog': 'Katalog noch nicht gelesen',
  'backupCheck.details.freshness': (p: { age: string }) => `Neueste Daten vor ${p.age}`,
  'module.nodeClocks.name': 'Uhren der Nodes',
  'module.nodeClocks.description':
    'Prüft, wie weit die Uhr jedes Nodes von der Zeitquelle abweicht (node-exporter über Prometheus).',
  'nodeClocks.skew.title': (p: { node: string; seconds: number }) =>
    `Uhr von ${p.node} geht ${p.seconds.toLocaleString('de-DE')} s falsch`,
  'nodeClocks.skew.cause':
    'Abweichende Uhren stören etcd (warnt ab 1 s zwischen Mitgliedern), TLS (neue Zertifikate gelten noch nicht) und Tokens (der API-Server erlaubt eine Minute). Läuft chrony oder systemd-timesyncd auf dem Node, und erreicht er seinen NTP-Server?',
  'nodeClocks.unsynced.title': (p: { node: string }) => `Uhr von ${p.node} nicht synchronisiert`,
  'nodeClocks.unsynced.cause':
    'Der Kernel meldet die Uhr als nicht synchronisiert, ihr möglicher Fehler ist auf 16 s gewachsen. Läuft chrony oder systemd-timesyncd, und erreicht er seinen NTP-Server?',
  'nodeClocks.stat.source': 'Messung',
  'nodeClocks.stat.measured': 'Gemessen',
  'nodeClocks.stat.worst': 'Größte Abweichung',
  'nodeClocks.stat.synced': 'Synchronisiert',
  'nodeClocks.stat.estimatedError': 'Geschätzter Fehler',
  'nodeClocks.needsPrometheus': 'braucht Prometheus',
  'nodeClocks.noMetrics': 'keine Zeitmetriken von node-exporter',
  'nodeClocks.summary.noPrometheus': 'Ohne Prometheus nicht messbar',
  'nodeClocks.summary.noMetrics': 'node-exporter liefert keine Zeitmetriken',
  'nodeClocks.summary.ok': (p: { n: number }) => `${n1(p.n, 'Uhr', 'Uhren')} genau`,
  'nodeClocks.summary.synced': (p: { n: number }) => `${n1(p.n, 'Uhr', 'Uhren')} synchronisiert`,

  // ---------- Neuere Images ----------
  'module.imageUpdates.name': 'Neuere Versionen',
  'module.imageUpdates.description':
    'Fragt die Registries der erkannten Komponenten nach neueren Versionen (Patch, Minor, Major), als Hinweis.',
  'imageUpdates.privacy': (p: { hosts: string }) =>
    `Schickt Namen von Images (keine Tags, keine Clusterdaten) an ihre Registry: ${p.hosts}.`,
  'imageUpdates.unreachable': 'Keine Registry erreichbar',
  'imageUpdates.title': (p: { name: string; version: string }) => `${p.name} ${p.version}: neuere Version verfügbar`,
  'imageUpdates.patch': (p: { version: string }) => `Patch: ${p.version}.`,
  'imageUpdates.minor': (p: { version: string }) => `Minor: ${p.version}.`,
  'imageUpdates.major': (p: { version: string }) => `Major: ${p.version}.`,
  'imageUpdates.releaseNotes': 'Vor dem Update die Release Notes lesen.',
  'imageUpdates.releaseNotesMajor':
    'Vor dem Update die Release Notes lesen: eine neue Major-Version kann Konfiguration oder APIs ändern.',
  'imageUpdates.stat.checked': 'Geprüft',
  'imageUpdates.stat.newer': 'Mit neuerer Version',
  'imageUpdates.stat.skipped': 'Nicht prüfbar (Tag, Registry)',
  'imageUpdates.stat.failed': 'Registry nicht erreichbar',
  'imageUpdates.summary.newer': (p: { n: number }) => `${n1(p.n, 'Komponente', 'Komponenten')} mit neuerer Version`,
  'imageUpdates.summary.none': (p: { n: number }) => `${n1(p.n, 'Komponente', 'Komponenten')} auf dem neuesten Stand`,

  // ---------- backups view ----------
  'backups.note.none': 'Noch kein erfolgreiches Backup',
  'backups.note.overdue': (p: { hours: number }) => `Älter als ${p.hours} h`,
  'backups.note.archiving': 'WAL-Archivierung schlägt fehl',
  'backups.note.onlyLocal': 'Nur auf den Nodes, keine Kopie in S3',
  'backups.note.lastFailed': 'Der letzte Lauf ist fehlgeschlagen',
  'backups.note.targetUnreachable': 'Backup-Ziel nicht erreichbar',
  'backups.note.detached': 'Nicht eingehängt, wird nicht automatisch gesichert',

  // ---------- pairing banner and admin CLI ----------
  'banner.ready': (p: { cluster: string }) => `Kubernanny für ${p.cluster} ist bereit.`,
  'banner.scan': 'Mit der App: diesen Code mit der Handykamera scannen.',
  'banner.image': (p: { link: string }) => `QR als Bild (falls der Code im Log nicht scannbar ist): ${p.link}`,
  'banner.link': (p: { link: string }) => `Oder den Link öffnen: ${p.link}`,
  'banner.web': (p: { link: string }) => `Im Browser: ${p.link}`,
  'banner.noIngress': (p: { command: string }) => `Ohne Ingress: ${p.command}`,
  'banner.thenLocalhost': 'und dann http://localhost:8080 nutzen.',
  'banner.code': (p: { code: string }) => `Pairing-Code: ${p.code} (einmal verwendbar, 60 Minuten gültig).`,
  'banner.key': (p: { fingerprint: string }) =>
    `Schlüssel des Agents: ${p.fingerprint} (zeigt die App beim Koppeln an).`,
  'banner.expired': (p: { command: string }) => `Abgelaufen? Neuer Code: ${p.command}`,
  'cli.device': (p: { id: string; name: string; paired: string; seen: string }) =>
    `${p.id}  ${p.name}  gekoppelt ${p.paired}  zuletzt ${p.seen}`,
  'cli.noDevices': 'Keine Geräte gekoppelt.',
  'cli.revoked': 'Gerät entfernt.',
  'cli.failed': (p: { status: number; body: string }) => `Fehler ${p.status}: ${p.body}`,
  'cli.usage': 'Befehle: pair | devices | revoke <id>',
  'cli.unreachable': (p: { socket: string; message: string }) =>
    `Agent nicht erreichbar über ${p.socket}: ${p.message}`,

  // ---------- module sheets: the objects of a module (modules/details.ts) ----------
  'detail.ready': 'bereit',
  'detail.notReady': 'nicht bereit',
  'detail.unknown': 'unbekannt',
  'detail.backupAgo': (p: { age: string }) => `Backup vor ${p.age}`,
  'detail.noBackup': 'Kein Backup',
  'detail.reconciled': (p: { age: string }) => `abgeglichen vor ${p.age}`,
  'detail.col.node': 'Node',
  'detail.col.free': 'Frei',
  'detail.col.scheduled': 'Zugesagt',
  'detail.col.job': 'Job',
  'detail.col.up': 'Erreichbar',
  'detail.col.down': 'Ausgefallen',
  'detail.cnpg.clusters': 'Datenbank-Cluster',
  'detail.cnpg.primary': (p: { pod: string }) => `Primary ${p.pod}`,
  'detail.cnpg.walOk': 'WAL-Archiv läuft',
  'detail.cnpg.walFailing': 'WAL-Archiv schlägt fehl',
  'detail.longhorn.volumes': 'Volumes',
  'detail.longhorn.nodes': 'Longhorn-Nodes',
  'detail.longhorn.attachedTo': (p: { node: string }) => `eingehängt auf ${p.node}`,
  'detail.longhorn.attached': 'eingehängt',
  'detail.longhorn.detached': 'nicht eingehängt',
  'detail.longhorn.healthy': 'gesund',
  'detail.longhorn.degraded': 'beeinträchtigt',
  'detail.longhorn.faulted': 'ausgefallen',
  'detail.longhorn.replicas': (p: { n: number }) => n1(p.n, 'Replikat', 'Replikate'),
  'detail.argocd.apps': 'Apps',
  'detail.argocd.into': (p: { namespace: string }) => `nach ${p.namespace}`,
  'detail.argocd.auto': 'synchronisiert selbst',
  'detail.argocd.manual': 'manuell',
  'detail.cert.certificates': 'Zertifikate',
  'detail.cert.issuers': 'Aussteller',
  'detail.cert.hosts': (p: { host: string; n: number }) => `${p.host} und ${p.n} weitere`,
  'detail.cert.left': (p: { age: string }) => `in ${p.age}`,
  'detail.cert.expired': 'abgelaufen',
  'detail.prometheus.targets': 'Ziele pro Job',
  'detail.ingress.routes': 'Routen',
  'detail.ingress.requests': (p: { n: number }) =>
    `${p.n.toLocaleString('de-DE', { maximumFractionDigits: 2 })} Anfragen/s`,
  'detail.ingress.errors': (p: { pct: number }) => `${p.pct.toLocaleString('de-DE')} % Fehler`,
  'detail.kured.waiting': 'Warten auf einen Neustart',
  'detail.kured.rebooting': 'startet gerade neu',
  'detail.kured.required': 'Neustart nötig',
  'detail.upgrade.plans': 'Upgrade-Pläne',
  'detail.upgrade.applying': (p: { nodes: string }) => `in Arbeit: ${p.nodes}`,
  'detail.upgrade.done': 'fertig',
  'detail.velero.schedules': 'Zeitpläne',
  'detail.etcd.members': 'Mitglieder',
  'detail.lookup': 'Abgleich',
  'detail.cores': (p: { milli: number }) =>
    `${(p.milli / 1000).toLocaleString('de-DE', { minimumFractionDigits: p.milli % 1000 ? 2 : 0, maximumFractionDigits: 2 })} ${p.milli === 1000 ? 'Kern' : 'Kerne'}`,
  'detail.cpuMem': (p: { cpu: string; mem: string }) => `${p.cpu}, ${p.mem}`,
  'detail.volumes': 'Volumes',
  'detail.pod.where': (p: { node: string; namespace: string }) => `auf ${p.node}, ${p.namespace}`,
  'detail.pod.restarts': (p: { n: number }) => n1(p.n, 'Neustart', 'Neustarts'),
  'detail.pod.oomLimit': (p: { limit: string; when?: string }) =>
    `OOMKilled am Limit von ${p.limit}${p.when ? `, ${p.when}` : ''}`,
  'detail.pod.oom': (p: { when?: string }) => `OOMKilled ohne Limit${p.when ? `, ${p.when}` : ''}`,
  'detail.pod.lastExit': (p: { reason: string; code: number; when?: string }) =>
    `zuletzt ${p.reason} (Exit ${p.code})${p.when ? `, ${p.when}` : ''}`,
  'detail.res.requests': (p: { cpu: string; mem: string }) => `Requests ${p.cpu}, ${p.mem}`,
  'detail.res.limits': (p: { cpu?: string; mem?: string }) =>
    [p.cpu ? `CPU-Limit ${p.cpu}` : 'kein CPU-Limit', p.mem ? `RAM-Limit ${p.mem}` : 'kein RAM-Limit'].join(', '),
  'detail.res.noLimits': 'kein Limit',
  'detail.volume.fill': (p: { pct: number }) => `${p.pct} % belegt`,
  'detail.cnpg.postgres': (p: { version: string }) => `PostgreSQL ${p.version}`,
  'detail.cnpg.storage': (p: { size: string }) => `${p.size} Speicher`,
  'detail.cnpg.scheduled': 'Geplante Backups',
  'detail.cnpg.lastRun': (p: { age: string }) => `zuletzt vor ${p.age}`,
  'detail.cnpg.forCluster': (p: { cluster: string }) => `für ${p.cluster}`,
  'detail.cnpg.hibernated': 'im Ruhezustand',
  'detail.cnpg.suspended': 'angehalten',
  'detail.longhorn.replicasOn': (p: { n: number; total: number; nodes: string }) =>
    `${p.n}/${p.total} Replikate auf ${p.nodes}`,
  'detail.argocd.lastSync': (p: { phase: string; age: string }) => `Sync ${p.phase} vor ${p.age}`,
  'detail.cert.issuer': (p: { issuer: string }) => `von ${p.issuer}`,
  'detail.cert.renews': (p: { age: string }) => `Erneuerung in ${p.age}`,
  'detail.cert.renewalOverdue': (p: { age: string }) => `Erneuerung seit ${p.age} fällig`,
  'detail.cert.challenges': 'Offene ACME-Challenges',
  'prometheus.stat.tsdb': 'TSDB auf der Platte',
  'prometheus.fact.retention': 'Aufbewahrung',
  'prometheus.fact.ruleFailures': 'Fehlgeschlagene Regelauswertungen (1 h)',
  'prometheus.fact.days': (p: { n: number }) => n1(p.n, 'Tag', 'Tage'),
  'prometheus.detail.down': 'Ausgefallene Ziele',
  'prometheus.detail.storage': 'Speicher und Regeln',
  'detail.node.title': 'Nodes',
  'detail.node.conditionSince': (p: { type: string; age: string }) => `${p.type} seit ${p.age}`,
  'detail.node.use': (p: { cpu: number; mem: number }) => `CPU ${p.cpu} %, RAM ${p.mem} %`,
  'detail.node.pods': (p: { n: number; capacity: number }) => `${p.n} von ${p.capacity} Pods`,
  'detail.node.disk': (p: { pct: number }) => `Platte ${p.pct} %`,
  'detail.node.cordoned': 'gesperrt',
  'detail.etcd.leader': 'Leader',
  'detail.etcd.db': (p: { size: string }) => `Datenbank ${p.size}`,
  'detail.etcd.fsync': (p: { ms: string }) => `WAL-fsync p99 ${p.ms} ms`,
  'loki.stat.ingestion': 'Aufnahme',
  'loki.perSecond': (p: { size: string }) => `${p.size}/s`,
  'loki.stat.errors': 'Serverfehler pro Minute',
  'detail.alertmanager.firing': 'Aktive Alerts',
  'detail.alertmanager.silences': 'Stummschaltungen',
  'detail.alertmanager.until': (p: { age: string }) => `endet in ${p.age}`,
  'detail.alertmanager.by': (p: { by: string }) => `von ${p.by}`,
  'stat.podsReady': 'Pods bereit',
  'fmt.number': (p: { n: number }) => p.n.toLocaleString('de-DE', { maximumFractionDigits: 3 }),
  'fmt.unit': (p: { n: number; unit: string }) =>
    `${p.n.toLocaleString('de-DE', { maximumFractionDigits: 3 })} ${p.unit}`,
  'state.argoHealth': (p: { s: string }) =>
    ({
      Healthy: 'gesund',
      Progressing: 'läuft an',
      Degraded: 'gestört',
      Missing: 'fehlt',
      Suspended: 'pausiert',
      Unknown: 'unbekannt',
    })[p.s] ?? p.s,
  'state.argoSync': (p: { s: string }) =>
    ({ Synced: 'synchron', OutOfSync: 'nicht synchron', Unknown: 'unbekannt' })[p.s] ?? p.s,
  'state.veleroPhase': (p: { s: string }) =>
    ({
      Completed: 'abgeschlossen',
      Failed: 'fehlgeschlagen',
      PartiallyFailed: 'teilweise fehlgeschlagen',
      InProgress: 'läuft',
      New: 'neu',
      FailedValidation: 'ungültig',
      Deleting: 'wird gelöscht',
    })[p.s] ?? p.s,
  'state.cnpgPhase': (p: { s: string }) =>
    ({
      'Cluster in healthy state': 'gesund',
      'Waiting for the instances to become active': 'wartet auf die Instanzen',
      'Setting up primary': 'richtet den Primary ein',
      'Creating a new replica': 'legt ein Replica an',
      'Failing over': 'Failover läuft',
      'Switchover in progress': 'Switchover läuft',
      'Upgrading cluster': 'wird aktualisiert',
      'Cluster cannot be reconciled': 'kann nicht abgeglichen werden',
    })[p.s] ?? p.s,
  'state.severity': (p: { s: string }) =>
    ({ critical: 'kritisch', warning: 'Warnung', info: 'Hinweis', none: 'ohne' })[p.s] ?? p.s,
  'detail.alertmanager.count': (p: { n: number; severity: string }) => `${p.n} × ${p.severity}`,
  'module.summary.more': (p: { first: string; n: number }) => `${p.first} (+${p.n} weitere)`,
  'cron.daily': (p: { time: string }) => `täglich ${p.time}`,
  'cron.weekly': (p: { day: string; time: string }) => `jeden ${p.day} ${p.time}`,
  'cron.hourly': (p: { minute: string }) => `stündlich zur Minute ${p.minute}`,
  'cron.day': (p: { d: number }) =>
    ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'][p.d] ?? String(p.d),
  'detail.runtime': 'Laufzeit',
  'detail.velero.ran': (p: { age: string }) => `Lauf vor ${p.age}`,
  'detail.velero.lastSuccess': (p: { age: string }) => `letzter Erfolg vor ${p.age}`,
  'timing.title': 'Letzte Prüfung',
  'timing.ms': (p: { n: number }) => `${p.n.toLocaleString('de-DE')} ms`,
  'timing.inventory': 'Cluster lesen',
  'timing.components': 'Komponenten (parallel)',
  'timing.core': 'Kubernetes-Checks (danach, parallel)',
  'timing.prometheus': 'Prometheus',
  'timing.prometheusSub': (p: { n: number; sum: string; slowest: string }) =>
    `${p.n} Abfragen, zusammen ${p.sum}, die längste ${p.slowest}, höchstens 8 gleichzeitig`,
  'timing.queries': (p: { n: number }) => n1(p.n, 'Abfrage', 'Abfragen'),
  'timing.total': 'Gesamt',
  'timing.slowestModules': 'Langsamste Module',
  'timing.slowestQueries': 'Langsamste Prometheus-Abfragen',
  'stat.rebootPending': 'Warten auf Neustart',
  'stat.plans': 'Pläne',
  'stat.nodesUpgrading': 'Nodes im Upgrade',
  'stat.schedules': 'Zeitpläne',

  ...componentsDe,
  ...standardAlertsDe,
};

/** Every key with its parameters, as the German catalog defines them. */
export type Messages = { [K in keyof typeof de]: (typeof de)[K] extends string ? string : (typeof de)[K] };
