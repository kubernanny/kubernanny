import type { MessageKey } from '../i18n/text';
import { t, Text } from '../i18n/text';

/**
 * How an issue comes about, for the app's "i" on every problem: where the
 * data comes from, the thresholds and the time window, in two or three
 * sentences, plus the section of docs/CHECKS.md (on the website at
 * kubernanny.app/docs/checks#<anchor>) with the details.
 *
 * One entry per module: the issues of a module share their source and
 * their logic. A module can set `explain` on an issue itself when one of its
 * issues needs more (the 5xx share of an ingress route does).
 * `explain.spec.ts` checks every module has an entry and every anchor exists.
 */
export const EXPLANATIONS: Record<string, { key: MessageKey; anchor: string }> = {
  nodes: { key: 'explain.nodes', anchor: 'nodes-nodes' },
  'node-clocks': { key: 'explain.nodeClocks', anchor: 'node-clocks-node-clocks' },
  etcd: { key: 'explain.etcd', anchor: 'etcd-etcd' },
  apiserver: { key: 'explain.apiserver', anchor: 'api-server-apiserver' },
  'kubernetes-support': { key: 'explain.kubernetesSupport', anchor: 'kubernetes-version-kubernetes-support' },
  'os-support': { key: 'explain.osSupport', anchor: 'operating-system-of-the-nodes-os-support' },
  pods: { key: 'explain.pods', anchor: 'workloads-pods' },
  pdb: { key: 'explain.pdb', anchor: 'disruption-budgets-pdb' },
  hpa: { key: 'explain.hpa', anchor: 'autoscalers-hpa' },
  routes: { key: 'explain.routes', anchor: 'addresses-routes' },
  volumes: { key: 'explain.volumes', anchor: 'volumes-volumes' },
  'standard-alerts': { key: 'explain.standardAlerts', anchor: 'standard-alerts-standard-alerts' },
  security: { key: 'explain.security', anchor: 'security-posture-security' },
  vulnerabilities: {
    key: 'explain.vulnerabilities',
    anchor: 'known-vulnerabilities-vulnerabilities-off-by-default',
  },
  'image-updates': { key: 'explain.imageUpdates', anchor: 'available-updates-image-updates-off-by-default' },
  longhorn: { key: 'explain.longhorn', anchor: 'longhorn-longhorn' },
  'cert-manager': { key: 'explain.certManager', anchor: 'cert-manager-cert-manager' },
  argocd: { key: 'explain.argocd', anchor: 'argo-cd-argocd' },
  'backup-check': { key: 'explain.backupCheck', anchor: 'backup-check-backup-check-prototype-off-by-default' },
  cnpg: { key: 'explain.cnpg', anchor: 'cloudnativepg-cnpg' },
  prometheus: { key: 'explain.prometheus', anchor: 'prometheus-prometheus' },
  alertmanager: { key: 'explain.alertmanager', anchor: 'alertmanager-alertmanager' },
  grafana: { key: 'explain.grafana', anchor: 'grafana-loki' },
  loki: { key: 'explain.loki', anchor: 'grafana-loki' },
  kured: { key: 'explain.kured', anchor: 'kured-kured' },
  'system-upgrade-controller': {
    key: 'explain.systemUpgrade',
    anchor: 'system-upgrade-controller-system-upgrade-controller',
  },
  velero: { key: 'explain.velero', anchor: 'velero-velero' },
  flux: { key: 'explain.reconciled', anchor: 'flux-external-secrets-infisical' },
  'external-secrets': { key: 'explain.reconciled', anchor: 'flux-external-secrets-infisical' },
  infisical: { key: 'explain.reconciled', anchor: 'flux-external-secrets-infisical' },
  gatus: { key: 'explain.gatus', anchor: 'gatus-gatus' },
  'uptime-kuma': { key: 'explain.uptimeKuma', anchor: 'uptime-kuma-uptime-kuma' },
  'rook-ceph': { key: 'explain.rookCeph', anchor: 'rook-ceph-rook-ceph' },
  traefik: { key: 'explain.ingress', anchor: 'traefik-ingress-nginx-traefik-ingress-nginx' },
  'ingress-nginx': { key: 'explain.ingress', anchor: 'traefik-ingress-nginx-traefik-ingress-nginx' },
  kyverno: { key: 'explain.policies', anchor: 'kyverno-gatekeeper-kyverno-gatekeeper' },
  gatekeeper: { key: 'explain.policies', anchor: 'kyverno-gatekeeper-kyverno-gatekeeper' },
  trivy: { key: 'explain.trivy', anchor: 'trivy-operator-trivy' },
  'metrics-server': { key: 'explain.metricsServer', anchor: 'metrics-server-metrics-server' },
};

/** Every recognised component without a deep check of its own: its workloads' health. */
const COMPONENT = { key: 'explain.component' as MessageKey, anchor: 'every-other-component' };

/** The explanation and docs anchor of an issue of `module`; an explanation the module set itself wins. */
export function explainIssue(module: string, own?: Text): { explain: Text; docs: string } {
  const entry = EXPLANATIONS[module] ?? COMPONENT;
  return { explain: own ?? (t as (k: MessageKey) => Text)(entry.key), docs: `checks#${entry.anchor}` };
}
