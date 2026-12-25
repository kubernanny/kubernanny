# Configuration

Kubernanny needs no configuration to run: install it, read the log, scan the code. Everything below is optional.

## Requirements

Kubernetes 1.23 or newer (the chart's `kubeVersion`; CI installs it into 1.23 and a current version). From 1.30 on, the chart also installs the admission policies that hold the agent to what its actions change ([PERMISSIONS.md](PERMISSIONS.md)); below that it leaves them out and says so after the install. `deploy/install.yaml` always contains them: on 1.23 to 1.29 `kubectl apply` reports `no matches for kind "ValidatingAdmissionPolicy"` for those objects and creates the rest.

## Helm values

Chart: `oci://ghcr.io/kubernanny/charts/kubernanny` (source: `deploy/helm/kubernanny`). Set only what differs from the defaults; how to keep that in Git, with Argo CD or Flux: [GITOPS.md](GITOPS.md). The chart checks the names and types of what you set (`values.schema.json`), so a misspelled value fails the install instead of being ignored.

| Value | Default | Effect |
|---|---|---|
| `clusterName` | `homelab` | Shown in the app and every notification |
| `image.repository` / `image.tag` | `ghcr.io/kubernanny/agent` / appVersion | Leave the tag alone: the permissions in the chart belong to that version |
| `image.pullPolicy` / `imagePullSecrets` | `IfNotPresent` / `[]` | For a mirror of the image in a private registry: `imagePullSecrets: [{ name: … }]` |
| `publicUrl` | `""` | Address the app uses, for pairing links. Defaults to `https://<ingress.host>` when the ingress is on |
| `notifications.ntfyUrl` | `""` | ntfy topic URL |
| `notifications.webhookUrl` | `""` | Discord, Slack, Gotify or any JSON endpoint |
| `notifications.webhookFormat` | `auto` | `auto`, `discord`, `slack`, `gotify`, `json` |
| `notifications.existingSecret` | `""` | Secret with `NTFY_TOKEN` and/or a secret `WEBHOOK_URL`; only these two keys are read, `webhookUrl` wins |
| `notifications.notifyAfterSeconds` | `300` | An issue must last this long before it is sent |
| `notifications.detail` | `full` | `minimal`: only the cluster name and counts leave the cluster (for ntfy.sh and other public services) |
| `checks.intervalSeconds` | `60` | |
| `checks.certWarnDays` / `certCriticalDays` | `14` / `3` | |
| `checks.backupMaxAgeHours` | `26` | CNPG and Velero; critical at twice. A schedule rarer than daily gets its own interval plus the same slack |
| `backupCheck.enabled` | `false` | Proves the CloudNativePG backups: lists the object store and restores into a sandbox namespace ([BACKUP-CHECK.md](BACKUP-CHECK.md)) |
| `backupCheck.namespace` / `createNamespace` | `kubernanny-restore-test` / `true` | The sandbox namespace, and whether the chart creates it |
| `backupCheck.targets` | `[]` | The databases to check; keys in [BACKUP-CHECK.md](BACKUP-CHECK.md) |
| `backupCheck.barmanImage` / `timeoutMinutes` / `successHint` | the plugin sidecar image / `60` / `false` | Image of the catalog job, the time a restore may take, and whether a passed check shows as a hint |
| `checks.disabled` | `[]` | Modules switched off for good by id, e.g. `[argocd, loki]` (ids in [CHECKS.md](CHECKS.md) and [COMPONENTS.md](COMPONENTS.md), e.g. `rook-ceph`, `traefik`, `ingress-nginx`, `kyverno`, `gatekeeper`, `trivy`, `node-clocks`, `os-support`, `image-updates`): not run, and no RBAC to read them. `notifications` switches all notifications off. The app cannot switch these on. |
| `actions.disabled` | `[]` | Action types switched off for good: `restart`, `argocd-sync`, `argocd-refresh`, `cnpg-backup`, `longhorn-backup`, `velero-backup`, `reconcile-now`, `uncordon`, `cleanup-pods`, `job-delete`, `logs`, and the opt-in `argocd-rollback`, `job-rerun`, `force-delete-terminating`, `argocd-terminate-op`, `argocd-sync-prune`, `argocd-sync-replace`, `pvc-expand`, `statefulset-recreate`. A permission is dropped once no enabled action of an enabled module needs it (`argocd-sync`, `argocd-refresh` and an enabled `argocd-rollback` or `argocd-terminate-op` share `patch` on Applications; `cleanup-pods` and `force-delete-terminating` share `delete` on pods). |
| `actions.enabled` | `[]` | Action types that are off until named here, each because its permission reaches further than the action if the agent pod were compromised ([SECURITY.md](SECURITY.md)): `argocd-rollback` (roll a manual-sync, single-source Argo CD app back to an earlier deployment from its history, from the Argo CD sheet, also when no issue is open; every rollback is announced), `job-rerun` (run a failed Job again: needs `create` on Jobs), `force-delete-terminating` (force-delete a pod stuck in Terminating on a NotReady or vanished node), `argocd-terminate-op` (end an Argo CD sync running for over 30 minutes), `argocd-sync-prune` (a sync may delete what is no longer in Git, after listing each resource and asking twice), `argocd-sync-replace` (a sync Kubernetes refused may replace the objects instead of patching them; fields other managers set are lost), `pvc-expand` (grow an almost full volume by a quarter; cannot be undone), `statefulset-recreate` (when Kubernetes refuses a change to a StatefulSet an Argo CD app manages, delete it without its pods and sync the app, which creates it anew: needs `delete` on StatefulSets, held to that by the admission policy) and `config-change-hint` (no button: lets the crash loop's restart offer check whether a ConfigMap of the environment changed after the start; needs `get` on ConfigMaps cluster-wide). The Argo CD ones add no RBAC verb (the same `patch` as a sync) but render an extra branch of the admission policy. `actions.disabled` and `rbac.allowActions: false` win; the app can switch them off but never on. Any other id fails the install. Leave it empty unless you need them ([CHECKS.md](CHECKS.md#actions)). |
| `checks.prometheusUrl` / `alertmanagerUrl` | `""` | Override discovery |
| `rbac.allowActions` | `true` | `false`: no write verbs at all, actions answer 403 |
| `rbac.admissionPolicy.enabled` | `true` | ValidatingAdmissionPolicies that limit the agent's write permissions to exactly what its actions change (the restart annotation, a plain Argo CD sync or refresh, uncordon only, deleting finished pods and failed Jobs only, the reconcile annotations, cert-manager's `Issuing` condition, plain backups; with the opt-in actions: a sync to a revision from the app's history, ending a running operation, a Job owned by a CronJob or labelled as a rerun, deleting a terminating pod, growing a PVC by at most half). Needs Kubernetes 1.30+; on older clusters the chart notes say it is missing |
| `service.type` / `service.port` | `ClusterIP` / `80` | |
| `ingress.enabled` / `className` / `host` / `annotations` / `tls` | off | Keep it on a VPN or behind SSO; see [SECURITY.md](SECURITY.md) |
| `serviceMonitor.enabled` / `interval` | off / `60s` | Prometheus Operator scrape of `kubernanny_*` |
| `networkPolicy.enabled` | `false` | Ingress to 8080 only from `networkPolicy.ingressControllerNamespace`, to 9100 only from `networkPolicy.monitoringNamespace` |
| `networkPolicy.egress.enabled` | `false` | Also restrict outbound: DNS, API server ports (`apiServerPorts`, default 443 and 6443), the monitoring namespace, HTTPS out (`internetHttps`) |
| `networkPolicy.egress.apiServerCIDRs` | `[]` | The API server's CIDRs. Empty: the API-server ports (443, 6443) stay open to any address, so `internetHttps: false` alone does not block HTTPS out |
| `resources` | 20m / 128Mi, limit 256Mi | Measured around 96 MB resident |
| `notifications.weeklyDigest` | `enabled: false, weekday: 1, hour: 9` | Weekly report through the configured channels ([NOTIFICATIONS.md](NOTIFICATIONS.md)) |
| `timezone` | `""` (UTC) | `TZ` of the agent, for the weekly report, e.g. `Europe/Berlin` |
| `history.persist` | `true` | Keeps the problem history of the last 7 days (the overview's strip, the incident list, the weekly report) and, without Prometheus, the agent's own CPU and memory record (5-minute buckets, 7 days) in the ConfigMap `kubernanny-history`, so a restart or a rollout continues the week. The chart creates the ConfigMap empty (`helm uninstall` removes it) and grants `get` and `patch` on that one name; at most 768 KiB. `false` (env `HISTORY_PERSIST=off`): no ConfigMap, no permission, every start begins a new week ([ARCHITECTURE.md](ARCHITECTURE.md#state-that-survives-a-restart-history)) |
| `logs.context` | `true` | Logs around an open problem in the app: the pods the issue names, from 10 minutes before it ([LOGS.md](LOGS.md)). Needs the `logs` action |
| `logs.browse` | `false` | Logs of any workload with search and a time range. Any paired device can then read every pod's logs ([LOGS.md](LOGS.md#what-a-device-can-read)) |
| `logs.lokiUrl` / `grafanaUrl` / `grafanaLokiDatasource` | `""` / `""` / `loki` | Loki when not detected; Grafana as the phone reaches it, for "Open in Grafana" links, and its Loki data source |
| `dashboards.enabled` | `false` | Grafana dashboards in the app, with search ([DASHBOARDS.md](DASHBOARDS.md)). Any paired device can then see them |
| `dashboards.url` / `existingSecret` | `""` / `""` | Grafana inside the cluster, and the Secret with a Viewer token under `GRAFANA_TOKEN`. Without a URL the detected Grafana is asked without a token (anonymous access) |
| `dashboards.only` | `[]` | Only these dashboards, by uid. Empty: every one the token can see |
| `checks.systemNamespaces` | `[]` | Namespaces the security posture check skips, on top of kube-system and the other system namespaces it knows |
| `vulnerabilities.enabled` | `false` | Switches the `vulnerabilities` module on for this install: sends component package names and versions to api.osv.dev (or `dbUrl`). It only covers the Kubernetes version and 19 recognised components, not your own images; Trivy Operator in the cluster covers every image (the `trivy` integration reads its reports, on by default when found). The app can still switch it off; `checks.disabled: [vulnerabilities]` locks it off. See [SECURITY-CHECKS.md](SECURITY-CHECKS.md) |
| `vulnerabilities.dbUrl` | `""` | OSV-compatible mirror instead of `https://api.osv.dev` (https, or http to an in-cluster `*.svc` host) |
| `vulnerabilities.dbNamespace` | `""` | With `networkPolicy.egress`: namespace of that mirror. Empty: HTTPS to anywhere is allowed while the module is enabled |
| `vulnerabilities.allowAccept` | `true` | `false`: nobody can mark an advisory as not applicable (built-in lookup and Trivy Operator findings); the API refuses (403 `ACCEPT_LOCKED`) before touching anything, and stored acceptances are ignored |
| `imageUpdates.enabled` | `false` | Switches on the lookup of newer image tags at the registries (`ENABLED_MODULES=image-updates`); sends repository names only. The app can still switch it off; `checks.disabled: [image-updates]` locks it off. Adds an HTTPS egress rule when `networkPolicy.egress.internetHttps` is false |
| `language` | `en` | `en` or `de`: notifications, the weekly report, the pairing banner in the pod log, and answers to callers that name no language. The app asks for its own UI language with every call. |
| `customComponents` | `[]` | Your own applications as components: `{ name, images: [prefix], category, icon, description }`, see [CHECKS.md](CHECKS.md#your-own-applications) |
| `relay.enabled` | `false` | Reach the agent from outside the VPN without an inbound port: one outbound WebSocket to the relay, which carries only end-to-end encrypted bytes ([RELAY.md](RELAY.md)). Off: no outbound connection at all |
| `relay.url` | `wss://relay.kubernanny.app` | The public relay, or your own (`deploy/relay/`, `relay/cloudflare/`) |
| `relay.egressPort` | `443` | Port for the NetworkPolicy egress rule to the relay |
| `notifications.appPush.enabled` | `true` | Push straight to the Kubernanny app, sealed per device, through the relay and Firebase ([NOTIFICATIONS.md](NOTIFICATIONS.md)). Nothing leaves until a device opts in, and that needs the relay. `false` (env `APP_PUSH=off`): the push routes answer 404, stored tokens are deleted on start, nothing is handed to the relay, the app shows it locked |
| `notifications.appPush.deadman.enabled` | `true` | The dead man's switch ([NOTIFICATIONS.md](NOTIFICATIONS.md#when-the-agent-goes-silent)): for each phone that asks for it, a sealed "agent silent" message left with the relay, sent when the agent stays away longer than the phone's grace. `false` (env `DEADMAN=off`): nothing is left with the relay (what an earlier run left is cleared on the next connection) and the app shows it switched off |
| `notifications.appPush.widgetRefreshMinutes` | `60` | Phones with a home-screen widget of this cluster get a silent status push (the state only, nothing shown) when no other push reached them for this many minutes ([NOTIFICATIONS.md](NOTIFICATIONS.md#the-home-screen-widget)). `0` off, otherwise at least 30 (env `WIDGET_REFRESH_MINUTES`) |
| `extraEnv`, `nodeSelector`, `tolerations`, `affinity` | | |

Example for a VPN-only Traefik setup with cert-manager and ntfy:

```yaml
clusterName: homelab
ingress:
  enabled: true
  className: traefik
  host: kubernanny.example.com
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt-prod
    traefik.ingress.kubernetes.io/router.middlewares: kube-system-vpn-only@kubernetescrd
notifications:
  ntfyUrl: https://ntfy.sh/homelab-7f3a9c1e2b
serviceMonitor:
  enabled: true
```

## Environment variables

The chart sets these; set them yourself with `deploy/install.yaml` or `docker run`.

| Variable | Default | Effect |
|---|---|---|
| `CLUSTER_NAME` | `cluster` | |
| `POD_NAMESPACE` | `kubernanny` | Namespace of the agent's own Secrets `kubernanny-identity` and `kubernanny-devices` (from the downward API) |
| `INTERNAL_SOCKET` | `/tmp/kubernanny.sock` | Unix socket of the internal API (end-to-end calls, admin CLI). At most 100 bytes. |
| `PUBLIC_URL` | | For pairing links and ntfy's click action |
| `PORT` | `8080` | API and web UI |
| `METRICS_PORT` | `9100` | `0` disables `/metrics` |
| `WEB_ROOT` | `/app/web` in the image | Directory of the web build; unset: API only |
| `CHECK_INTERVAL_SECONDS` | `60` | |
| `NOTIFY_AFTER_SECONDS` | `300` | |
| `NTFY_URL`, `NTFY_TOKEN` | | HTTPS, or HTTP only to an in-cluster `*.svc` host; the agent refuses to start otherwise |
| `WEBHOOK_URL`, `WEBHOOK_FORMAT` | `auto` | same rule |
| `NOTIFY_DETAIL` | `full` | `minimal`: no names, hosts or messages in notifications |
| `CERT_WARN_DAYS`, `CERT_CRITICAL_DAYS` | `14`, `3` | |
| `BACKUP_MAX_AGE_HOURS` | `26` | |
| `DISABLED_MODULES` | | Comma-separated module ids switched off in the deployment. The chart sets it from `checks.disabled`. |
| `DIGEST`, `DIGEST_WEEKDAY`, `DIGEST_HOUR` | off, 1, 9 | `DIGEST=weekly` turns the weekly report on |
| `TZ` | UTC | Time zone of the agent |
| `ENABLED_MODULES` | | Comma-separated modules that are off by default (`vulnerabilities`), switched on for this install. The chart sets it from `vulnerabilities.enabled`. |
| `VULN_DB_URL` | `https://api.osv.dev` | OSV-compatible vulnerability database; https, or http only to an in-cluster `*.svc` host |
| `SECURITY_SYSTEM_NAMESPACES` | | Comma-separated namespaces the security posture check skips, in addition to the built-in ones |
| `LANGUAGE` | `en` | `en` or `de`, see the Helm value `language`. glibc uses the same variable as a list (`de_DE:en`): the first entry counts; anything unknown means English. |
| `UPTIME_KUMA_STATUS_PAGE` | | Slug of a published Uptime Kuma status page (letters, digits, dashes). The `uptime-kuma` module then reads its monitors; without it only the pods are checked. Helm: `extraEnv: [{ name: UPTIME_KUMA_STATUS_PAGE, value: homelab }]`. In demo mode it defaults to `homelab`. |
| `RELAY_URL` | | `wss://` relay address (`ws://` only for localhost or an in-cluster `*.svc` host). Unset: no outbound connection. The chart sets it from `relay.enabled` / `relay.url`. The relay's own settings (limits, `TRUST_PROXY`) are in [RELAY.md](RELAY.md). |
| `APP_PUSH` | `on` | `off` disables native push for good (Helm `notifications.appPush.enabled`) |
| `DEADMAN` | `on` | `off` disables the dead man's switch (Helm `notifications.appPush.deadman.enabled`) |
| `WIDGET_REFRESH_MINUTES` | `60` | silent status push for widgets after this long without other pushes; `0` off, 30 to 1440 otherwise (Helm `notifications.appPush.widgetRefreshMinutes`) |
| `LOGS_CONTEXT`, `LOGS_BROWSE` | `on`, `off` | Logs around a problem, and of any workload (Helm `logs.context`, `logs.browse`) |
| `LOKI_URL`, `GRAFANA_URL`, `GRAFANA_LOKI_DATASOURCE` | | Helm `logs.lokiUrl`, `logs.grafanaUrl`, `logs.grafanaLokiDatasource` |
| `DASHBOARDS`, `DASHBOARDS_URL`, `DASHBOARDS_ONLY`, `GRAFANA_TOKEN` | off | Grafana dashboards in the app (Helm `dashboards.*`); `DASHBOARDS_ONLY` is a comma-separated list of uids |
| `CUSTOM_COMPONENTS` | | JSON array of your own components (the chart sets it from `customComponents`) |
| `DISABLED_ACTIONS` | | Comma-separated action types switched off in the deployment. The chart sets it from `actions.disabled`, plus every write action without `rbac.allowActions`. |
| `ENABLED_ACTIONS` | | Comma-separated opt-in action types (`argocd-rollback`, `job-rerun`, `force-delete-terminating`, `argocd-terminate-op`, `argocd-sync-prune`, `argocd-sync-replace`, `pvc-expand`, `statefulset-recreate`, `config-change-hint`); the chart sets it from `actions.enabled`. Anything else stops the start. `DISABLED_ACTIONS` wins. In demo mode all of them are on. |
| `PROMETHEUS_URL`, `ALERTMANAGER_URL` | | Override discovery |
| `CORS_ORIGINS` | Capacitor, Ionic and localhost dev origins | Comma-separated; the web UI served by the agent needs none |
| `PAIRING_LOG` | `true` | `false`: no pairing banner in the log |
| `POD_NAME` | (the chart sets it) | The holder name in the Lease that decides which pod notifies, runs actions and holds the relay during a rolling update. Unset (outside a pod): always in charge, no Lease |
| `LEASE_NAME` | `kubernanny` | Name of that Lease in the agent's namespace (the Role grants exactly this name) |
| `SHUTDOWN_DELAY_SECONDS` | `5` | After SIGTERM: unready and handed over at once, but still answering this long while the endpoints are removed; then requests in flight get up to 10 s |
| `READY_TIMEOUT_SECONDS` | `90` | `/readyz` turns ready after the first check run, or after this long without one |
| `HISTORY_PERSIST` | `on` | `off`: the problem history and the own CPU and memory record stay in memory only (Helm `history.persist`). Never written in demo mode |
| `NODE_EXTRA_CA_CERTS` | ServiceAccount CA (chart) | Lets Node trust the API server |
| `DEMO` | | Built-in demo cluster, every device counts as paired and any pairing code works: `broken`, `warning`, `healthy`, `1` or `true` (= `broken`) turn it on; unset, empty, `0`, `false` or `off` turn it off; any other value stops the agent at start |
| `K8S_API_URL`, `K8S_TOKEN` | | Development outside a cluster, e.g. `kubectl proxy` on `http://127.0.0.1:8001` |

Invalid values fail the start with a clear message instead of running with a surprise: unknown ids in `DISABLED_MODULES` / `DISABLED_ACTIONS`, any id in `ENABLED_ACTIONS` that is not an opt-in action type (the chart also refuses unknown ids in `checks.disabled` / `actions.disabled` / `actions.enabled`), and any unrecognised value of `VULN_ACCEPT`, `NOTIFY_DETAIL`, `WEBHOOK_FORMAT`, `DIGEST`, `PAIRING_LOG`, `METRICS_PORT`, `APP_PUSH`, `DEADMAN` or `DEMO`. `DIGEST_WEEKDAY` takes 0 to 6 and `DIGEST_HOUR` 0 to 23, `WIDGET_REFRESH_MINUTES` 0 or 30 to 1440. `checks.disabled: [prometheus]` means no Prometheus request at all, from any module.

## Accepting hints

A deliberate hint (security: `host-access`, `root`, `no-memory-limit`, `mutable-image`; standard alerts: `cpu-throttled`; `privileged` never) is accepted with the annotation `kubernanny.io/accept: "<key>: <reason>"` on the workload, not with a Helm value: [SECURITY-CHECKS.md](SECURITY-CHECKS.md#accepting-a-hint-in-git-kubernannyioaccept).

## The app

Per cluster the app stores a name, the agent address and the agent's public key with Capacitor Preferences (`UserDefaults` on iOS, `SharedPreferences` on Android, `localStorage` on the web). This device's private key goes to the iOS Keychain or the Android Keystore (`@aparajita/capacitor-secure-storage`, "this device only"); on the web to the origin's storage. Keys stored by earlier versions are moved there on the first start. It polls every 30 seconds while in the foreground. Light and dark mode follow the system.

Cluster settings, "What is checked", switches every check, recognised component, action type and notifications off and on, within what the Helm values allow. A row the deployment locked shows a lock and why (opt-in, or switched off in Helm) and, for an opt-in action, the Helm values to paste; an issue shows the actions it would offer but that are locked the same way. These switches are soft: they stop the agent from using a permission that RBAC still grants, and any paired device can flip them back. They are stored in the ConfigMap `kubernanny-settings`; `kubectl -n kubernanny delete configmap kubernanny-settings` resets them. Hard and soft switches and what each removes: [PERMISSIONS.md](PERMISSIONS.md#switch---what-is-removed).
