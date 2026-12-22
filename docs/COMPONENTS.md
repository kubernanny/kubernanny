# Recognised components

Kubernanny recognises components by the container images of their Deployments, StatefulSets and DaemonSets (`agent/src/discovery/catalog.ts`), so it does not matter which chart, operator or namespace installed them.

**Deep check** means a dedicated integration reads the component's own state (CRDs, health endpoints, Prometheus). Every other component is checked through its workloads (ready replicas, crashing pods, stuck rollouts) and shows its version, namespace and ingress URL.

This file is checked against the catalog by `agent/src/docs.spec.ts`: a component added to the catalog without a line here fails the tests.

## Storage

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `longhorn` | Longhorn | Replicated block storage across all nodes. | yes |
| `local-path` | Local Path Provisioner | Volumes straight on a node's disk. |  |
| `rook-ceph` | Rook Ceph | Ceph cluster run by an operator. | yes |
| `openebs` | OpenEBS | Container attached storage. |  |
| `minio` | MinIO | S3-compatible object storage. |  |
| `nfs-provisioner` | NFS Provisioner | Volumes on an NFS share. |  |

## GitOps

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `argocd` | Argo CD | Keeps the cluster in step with the Git repository. | yes |
| `argocd-image-updater` | Argo CD Image Updater | Writes new image tags into Argo apps. |  |
| `flux` | Flux | The CNCF GitOps controller. | yes |
| `renovate` | Renovate | Keeps dependencies up to date. |  |

## Databases

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `cnpg` | CloudNativePG | PostgreSQL operator with replication and backups. | yes |
| `postgres` | PostgreSQL | Database. |  |
| `mariadb` | MariaDB / MySQL | Database. |  |
| `redis` | Redis / Valkey | In-memory store and cache. |  |
| `mongodb` | MongoDB | Document database. |  |

## Certificates

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `cert-manager` | cert-manager | Issues and renews TLS certificates. | yes |

## Observability

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `prometheus` | Prometheus | Collects metrics and evaluates rules. | yes |
| `alertmanager` | Alertmanager | Groups and routes alerts. | yes |
| `prometheus-operator` | Prometheus Operator | Manages Prometheus and Alertmanager. |  |
| `grafana` | Grafana | Dashboards for metrics and logs. | yes |
| `loki` | Loki | Stores and searches logs. | yes |
| `promtail` | Promtail | Ships container logs to Loki. |  |
| `alloy` | Grafana Alloy | Collects metrics, logs and traces. |  |
| `tempo` | Tempo | Stores traces. |  |
| `kube-state-metrics` | kube-state-metrics | Metrics about Kubernetes objects. |  |
| `node-exporter` | Node Exporter | Node metrics (CPU, disk, network). |  |
| `blackbox-exporter` | Blackbox Exporter | Probes endpoints from the outside. |  |
| `uptime-kuma` | Uptime Kuma | Uptime of services. | yes (with `UPTIME_KUMA_STATUS_PAGE`) |
| `gatus` | Gatus | Status page and uptime checks. | yes |
| `metrics-server` | metrics-server | Current CPU and memory figures for kubectl top and HPAs. | yes |

## Networking

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `traefik` | Traefik | Ingress controller and reverse proxy. | yes (with Prometheus) |
| `ingress-nginx` | ingress-nginx | Ingress controller. | yes (with Prometheus) |
| `coredns` | CoreDNS | DNS inside the cluster. |  |
| `cilium` | Cilium | Network plugin (CNI). |  |
| `calico` | Calico / Canal | Network plugin (CNI). |  |
| `flannel` | Flannel | Network plugin (CNI). |  |
| `metallb` | MetalLB | LoadBalancer IPs on your own network. |  |
| `kube-vip` | kube-vip | Virtual IP for the API and services. |  |
| `external-dns` | ExternalDNS | Keeps DNS records in step with ingresses. |  |
| `cloudflared` | Cloudflare Tunnel | Tunnel to the internet without open ports. |  |
| `tailscale` | Tailscale | VPN between devices. |  |
| `wireguard` | WireGuard | VPN. |  |
| `pihole` | Pi-hole / AdGuard | DNS with an ad blocker. |  |

## Security

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `infisical` | Infisical | Secret management. | yes |
| `external-secrets` | External Secrets | Pulls secrets from external vaults. | yes |
| `sealed-secrets` | Sealed Secrets | Encrypted secrets in Git. |  |
| `vault` | Vault | Secret vault. |  |
| `kyverno` | Kyverno | Policies for resources. | yes |
| `trivy` | Trivy Operator | Scans every image in the cluster for known vulnerabilities. | yes |
| `gatekeeper` | OPA Gatekeeper | Policies for resources with Open Policy Agent. | yes |
| `authentik` | authentik | Single sign-on. |  |
| `keycloak` | Keycloak | Single sign-on. |  |
| `crowdsec` | CrowdSec | Detects and blocks attacks. |  |

## Maintenance

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `kured` | kured | Reboots nodes one by one after updates. | yes |
| `system-upgrade-controller` | System Upgrade Controller | Upgrades k3s/RKE2 according to plans. | yes |
| `descheduler` | Descheduler | Spreads pods across the nodes again. |  |
| `reloader` | Reloader | Restarts pods when their secrets change. |  |
| `keel` | Keel | Updates images automatically. |  |

## Backup

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `velero` | Velero | Backups of resources and volumes. | yes |
| `k8up` | K8up | Backups with restic. |  |
| `volsync` | VolSync | Replicates and backs up volumes. |  |

## Platform

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `rancher` | Rancher | Cluster management UI. |  |
| `portainer` | Portainer | Management UI. |  |
| `harbor` | Harbor | Your own container registry. |  |
| `registry` | Registry | Container registry. |  |
| `kubernanny` | Kubernanny | This agent. |  |

## Self-hosted apps

| Id | Component | What it is | Deep check |
|---|---|---|---|
| `nextcloud` | Nextcloud | Files, calendars, contacts. |  |
| `immich` | Immich | Photos and videos. |  |
| `jellyfin` | Jellyfin | Media server. |  |
| `plex` | Plex | Media server. |  |
| `home-assistant` | Home Assistant | Home automation. |  |
| `vaultwarden` | Vaultwarden | Password manager. |  |
| `paperless` | Paperless-ngx | Document archive. |  |
| `gitea` | Gitea / Forgejo | Git hosting. |  |
| `discourse` | Discourse | Forum. |  |
| `weblate` | Weblate | Translation platform. |  |
| `pgadmin` | pgAdmin | UI for PostgreSQL. |  |
| `n8n` | n8n | Automations. |  |
| `mealie` | Mealie | Recipes. |  |

## Adding one

One line in `agent/src/discovery/catalog.ts`:

```ts
{ id: 'harbor', name: 'Harbor', category: 'platform', icon: 'boat-outline', images: img('goharbor/harbor-core'), description: t('component.harbor') },
```

`img('a/b')` matches `…/a/b:tag` and `…/a/b@sha256:…` on any registry. Use an icon from [ionicons](https://ionic.io/ionicons) and register it in `app/src/app/core/icons.ts` (generated, see `docs/DEVELOPMENT.md`). For a deep check, see *A new integration* in the same file.
