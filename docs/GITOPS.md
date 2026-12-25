# Kubernanny in a GitOps repository

Use the published chart and keep only your values in Git. Do not copy the chart's templates, and leave `image.tag` alone: a release is the agent, its permissions and its admission policies together. A newer agent with the permissions of an older chart runs, but what it cannot read it cannot check.

The chart is `oci://ghcr.io/kubernanny/charts/kubernanny`, one version per release ([CHANGELOG](../CHANGELOG.md)), signed ([SECURITY.md](SECURITY.md#supply-chain)). Every value: [CONFIGURATION.md](CONFIGURATION.md#helm-values).

## A small chart of your own

For repositories with one folder per app, whatever deploys them. Two files:

```yaml
# charts/kubernanny/Chart.yaml
apiVersion: v2
name: kubernanny-homelab
version: 1.0.0
dependencies:
  - name: kubernanny
    version: 0.10.0 # x-release-please-version
    repository: oci://ghcr.io/kubernanny/charts
```

```yaml
# charts/kubernanny/values.yaml: only what differs from the defaults,
# below the name of the dependency
kubernanny:
  clusterName: homelab
  timezone: Europe/Berlin
  ingress:
    enabled: true
    className: traefik
    host: kubernanny.example.com
    annotations:
      cert-manager.io/cluster-issuer: letsencrypt-prod
  serviceMonitor:
    enabled: true
  networkPolicy:
    enabled: true
```

The chart of your own has no templates. Argo CD builds the dependency itself; by hand it is `helm dependency update charts/kubernanny && helm template kubernanny charts/kubernanny -n kubernanny`.

## Argo CD, without a chart of your own

The values are in the Application. `repoURL` has no `oci://`:

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: kubernanny
  namespace: argocd
spec:
  project: default
  source:
    repoURL: ghcr.io/kubernanny/charts
    chart: kubernanny
    targetRevision: 0.10.0 # x-release-please-version
    helm:
      valuesObject:
        clusterName: homelab
        timezone: Europe/Berlin
  destination:
    server: https://kubernetes.default.svc
    namespace: kubernanny
  syncPolicy:
    syncOptions: [CreateNamespace=true]
```

## Flux

The namespace `kubernanny` has to exist.

```yaml
apiVersion: source.toolkit.fluxcd.io/v1
kind: OCIRepository
metadata:
  name: kubernanny
  namespace: kubernanny
spec:
  interval: 1h
  url: oci://ghcr.io/kubernanny/charts/kubernanny
  layerSelector:
    mediaType: application/vnd.cncf.helm.chart.content.v1.tar+gzip
    operation: copy
  ref:
    tag: 0.10.0 # x-release-please-version
---
apiVersion: helm.toolkit.fluxcd.io/v2
kind: HelmRelease
metadata:
  name: kubernanny
  namespace: kubernanny
spec:
  interval: 1h
  chartRef:
    kind: OCIRepository
    name: kubernanny
  values:
    clusterName: homelab
    timezone: Europe/Berlin
```

## Updates

Renovate finds the version in `Chart.yaml` by itself. For Argo CD Applications and Flux objects it needs to know where they are (`argocd.managerFilePatterns`, `flux.managerFilePatterns`). A bump of the chart is the whole update. An image updater that only follows `ghcr.io/kubernanny/agent` is not enough: it leaves the permissions behind.

## Moving from a copy of the chart

Names and labels of the objects come from the release name and not from the chart's, so nothing is recreated when the release (in Argo CD: the Application) keeps its name:

1. Delete `templates/` and `files/`, put the dependency into `Chart.yaml`.
2. Keep only the values you changed and indent them below `kubernanny:`. Remove `image.tag`.
3. Compare before you sync: `helm template` of both versions should differ in the label `helm.sh/chart` only, if the copy was of the same release.

Paired devices, the agent's key and the settings made in the app are not part of the chart and stay.
