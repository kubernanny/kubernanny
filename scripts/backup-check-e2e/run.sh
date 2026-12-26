#!/usr/bin/env bash
# The backup check against real databases: CloudNativePG with both kinds of backup (barman-cloud plugin and
# in-tree), an S3 server, real backups, real restores. Proves that a good backup passes, that rows written after
# the base backup come back from the WAL archive, that a broken one fails and says why, and that nothing stays behind.
# The checks run with the permissions the Helm chart gives the agent, not as an administrator.
#
#   scripts/backup-check-e2e/run.sh
#
# Only for a THROWAWAY cluster that kubectl points at (KUBECTL="…" for another command): it creates namespaces and
# an S3 server with a fixed password (agent/src/backup-check/testbed.yaml) and leaves them there. Needs jq, node,
# helm and the built agent (cd agent && npm run build). With SKIP_OPERATORS=1, CloudNativePG, cert-manager and the
# plugin are already installed.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
KUBECTL=${KUBECTL:-kubectl}
HELM=${HELM:-helm}
CNPG_CHART=0.30.0
PLUGIN_CHART=0.9.0
CERT_MANAGER_CHART=v1.22.0
SANDBOX=kubernanny-restore-test
WORK=$(mktemp -d)
PROXY=

k() { $KUBECTL "$@"; }
step() { echo "ok    $*"; }
fail() { echo "FAIL  $*"; exit 1; }
until_ok() { # <seconds> <what> <command...>
  local end=$((SECONDS + $1)) what=$2; shift 2
  until "$@" >/dev/null 2>&1; do [ $SECONDS -lt $end ] || fail "$what"; sleep 2; done
  step "$what"
}
cleanup() {
  code=$?
  if [ -n "$PROXY" ]; then kill "$PROXY" 2>/dev/null || true; fi
  if [ $code -ne 0 ]; then
    k get pods -A || true
    k -n $SANDBOX get events --sort-by=.lastTimestamp | tail -15 || true
    tail -n 60 "$WORK"/*.json "$WORK"/*.log 2>/dev/null || true
  fi
  rm -rf "$WORK"
  exit $code
}
trap cleanup EXIT

if [ -z "${SKIP_OPERATORS:-}" ]; then
  helm install cert-manager oci://quay.io/jetstack/charts/cert-manager --version $CERT_MANAGER_CHART \
    -n cert-manager --create-namespace --set crds.enabled=true --wait --timeout 240s >/dev/null &
  helm install cnpg oci://ghcr.io/cloudnative-pg/charts/cloudnative-pg --version $CNPG_CHART \
    -n cnpg-system --create-namespace --wait --timeout 240s >/dev/null &
  wait -n && wait -n || fail "installing the operators"
  helm install plugin-barman-cloud oci://ghcr.io/cloudnative-pg/charts/plugin-barman-cloud --version $PLUGIN_CHART \
    -n cnpg-system --wait --timeout 240s >/dev/null || fail "installing the barman-cloud plugin"
  step "the operators are installed"
fi

k apply -f - <"$ROOT/agent/src/backup-check/testbed.yaml" >/dev/null 2>&1 || fail "the test bed"

# The chart, for the agent's account and its permissions. Its pod never starts (no such image): the checks run from
# here, as this account.
AGENT=system:serviceaccount:kubernanny:kubernanny
$HELM upgrade --install kubernanny "$ROOT/deploy/helm/kubernanny" -n kubernanny --create-namespace \
  --set image.repository=registry.invalid/kubernanny --set backupCheck.enabled=true --set backupCheck.createNamespace=false \
  >/dev/null || fail "installing the chart"
[ "$(k --as="$AGENT" -n $SANDBOX auth can-i create jobs)" = yes ] || fail "the agent may not create jobs in the sandbox"
[ "$(k --as="$AGENT" -n shop auth can-i create jobs 2>/dev/null)" = no ] || fail "the agent may create jobs outside the sandbox"
# What the Role would allow, and the admission policies must not. A policy takes a moment to be active.
job() { # <namespace> <managed-by> <pod-extra>
  cat <<EOF
{"apiVersion":"batch/v1","kind":"Job","metadata":{"generateName":"try-","namespace":"$1","labels":{"app.kubernetes.io/managed-by":"$2"}},
 "spec":{"template":{"spec":{"restartPolicy":"Never","automountServiceAccountToken":false,"securityContext":{"runAsNonRoot":true,"seccompProfile":{"type":"RuntimeDefault"}}$3,
 "containers":[{"name":"c","image":"registry.invalid/c","securityContext":{"allowPrivilegeEscalation":false,"capabilities":{"drop":["ALL"]}}}]}}}}
EOF
}
cluster() { # <spec-extra> [metadata-extra]
  echo '{"apiVersion":"postgresql.cnpg.io/v1","kind":"Cluster","metadata":{"generateName":"try-","namespace":"'$SANDBOX'","labels":{"app.kubernetes.io/managed-by":"kubernanny-backup-check"}'"${2:-}"'},"spec":{"instances":1,"storage":{"size":"1Gi"}'"$1"'}}'
}
RECOVERY=',"externalClusters":[{"name":"o","plugin":{"name":"barman-cloud.cloudnative-pg.io","parameters":{"barmanObjectName":"x"}}}],"bootstrap":{"recovery":{"source":"o"}}'
as_agent() { k --as="$AGENT" create --dry-run=server -f - 2>&1; }
refused() { local out; out=$(as_agent) || true; grep -q ValidatingAdmissionPolicy <<<"$out"; }
foreign_refused() { job $SANDBOX someone-else '' | refused; }
until_ok 60 "a Job that is no restore check is refused" foreign_refused
job $SANDBOX kubernanny-backup-check '' | as_agent >"$WORK/try.log" || fail "a restore check's Job is refused: $(cat "$WORK/try.log")"
job $SANDBOX kubernanny-backup-check ',"hostNetwork":true' | refused || fail "a Job with host network is allowed"
job $SANDBOX kubernanny-backup-check ',"serviceAccountName":"other"' | refused || fail "a Job with another ServiceAccount is allowed"
job $SANDBOX kubernanny-backup-check ',"volumes":[{"name":"h","hostPath":{"path":"/"}}]' | refused || fail "a Job with a host path is allowed"
cluster "$RECOVERY" | as_agent >"$WORK/try.log" || fail "a restored Cluster is refused: $(cat "$WORK/try.log")"
cluster "$RECOVERY"',"serviceAccountTemplate":{"metadata":{"annotations":{"a":"b"}}}' | refused || fail "a restored Cluster with a ServiceAccount template is allowed"
cluster "$RECOVERY"',"env":[{"name":"A","value":"b"}]' | refused || fail "a restored Cluster with an environment is allowed"
job $SANDBOX kubernanny-backup-check ',"initContainers":[{"name":"i","image":"registry.invalid/i"}]' | refused || fail "a Job with an init container is allowed"
cluster "$RECOVERY" ',"annotations":{"cnpg.io/podPatch":"[]"}' | refused || fail "a restored Cluster that patches its pods is allowed"
cluster "$RECOVERY"',"inheritedMetadata":{"annotations":{"a":"b"}}' | refused || fail "a restored Cluster with annotations for its pods is allowed"
cluster "$RECOVERY"',"podSecurityContext":{"runAsUser":0}' | refused || fail "a restored Cluster with its own security context is allowed"
cluster '' | refused || fail "a Cluster that restores nothing is allowed"
cluster "$RECOVERY"',"plugins":[{"name":"barman-cloud.cloudnative-pg.io","isWALArchiver":true,"parameters":{"barmanObjectName":"x"}}]' | refused ||
  fail "a restored Cluster that archives is allowed"
step "the checks run with the chart's permissions, and the policies refuse everything beyond them"

healthy() { [ "$(k -n "$1" get cluster "$2" -o jsonpath='{.status.phase}')" = 'Cluster in healthy state' ]; }
until_ok 300 "the plugin source runs" healthy shop shop-db
until_ok 300 "the in-tree source runs" healthy legacy legacy-db

RUN=e2e-$(date +%s)
k apply -f - >/dev/null 2>&1 <<EOF || fail "asking for backups"
apiVersion: postgresql.cnpg.io/v1
kind: Backup
metadata: { name: $RUN, namespace: shop }
spec: { method: plugin, cluster: { name: shop-db }, pluginConfiguration: { name: barman-cloud.cloudnative-pg.io } }
---
apiVersion: postgresql.cnpg.io/v1
kind: Backup
metadata: { name: $RUN, namespace: legacy }
spec: { method: barmanObjectStore, cluster: { name: legacy-db } }
---
apiVersion: v1
kind: Secret
metadata: { name: legacy-wrong, namespace: $SANDBOX }
stringData: { S3_ACCESS_KEY_ID: testbed, S3_SECRET_ACCESS_KEY: not-the-key }
EOF
backed_up() { [ "$(k -n "$1" get backup "$RUN" -o jsonpath='{.status.phase}')" = completed ]; }
until_ok 180 "the plugin took a backup" backed_up shop
until_ok 180 "CNPG took a backup" backed_up legacy

# A row the base backup does not have: only the WAL archive can bring it back.
sql() { k -n shop exec shop-db-1 -c postgres -- psql -At -d shop -c "$1"; }
sql "insert into orders (created_at, total) values ('2031-01-01T00:00:00Z', 1)" >/dev/null
WAL=$(sql "select pg_walfile_name(pg_current_wal_lsn())")
sql "select pg_switch_wal()" >/dev/null
archived() { [ "$(sql "select last_archived_wal >= '$WAL' from pg_stat_archiver")" = t ]; }
until_ok 120 "the row written after the backup is in the WAL archive" archived

if [ -z "${K8S_API_URL:-}" ]; then
  k --as="$AGENT" proxy --port 18001 >/dev/null 2>&1 &
  PROXY=$!
  export K8S_API_URL=http://127.0.0.1:18001
  until_ok 20 "the API answers" curl -sf "$K8S_API_URL/version"
fi
check() { # <name> <targets>: one JSON object per result in $WORK/<name>.json
  BACKUP_CHECK=on BACKUP_CHECK_NAMESPACE=$SANDBOX BACKUP_CHECK_TARGETS=$2 \
    node "$ROOT/agent/dist/backup-check/cli.js" >"$WORK/$1.json" 2>"$WORK/$1.log"
}
FRESH='"freshness":{"database":"shop","sql":"select max(created_at) from orders"}'
pids=()
check plugin '[{"namespace":"shop","cluster":"shop-db","objectStore":"shop-store",'"$FRESH"'}]' & pids+=($!)
check intree '[{"namespace":"legacy","cluster":"legacy-db","credentialsSecret":"legacy-readonly"}]' & pids+=($!)
check wrong-key '[{"namespace":"legacy","cluster":"legacy-db","credentialsSecret":"legacy-wrong","restore":{"timeoutMinutes":2}}]' & pids+=($!)
check no-backup '[{"namespace":"shop","cluster":"shop-db","objectStore":"shop-store","serverName":"nobody","restore":{"timeoutMinutes":2}}]' & pids+=($!)
SECRET='"freshness":{"database":"shop","sql":"select '"'value-of-a-customer'"'"}'
check bad-query '[{"namespace":"shop","cluster":"shop-db","objectStore":"shop-store",'"$SECRET"'}]' & pids+=($!)
codes=()
for pid in "${pids[@]}"; do if wait "$pid"; then codes+=(0); else codes+=($?); fi; done

expect() { # <name> <what> <jq over the list of results>
  jq -es "$3" "$WORK/$1.json" >/dev/null || fail "$1: $2"
  step "$1: $2"
}
for name in plugin intree; do
  expect $name "the backup list was read" '.[0] | .kind == "catalog" and .ok and .backupCount >= 1'
  expect $name "the backup restores and holds the data" '.[1] | .kind == "restore" and .ok and any(.databases[]; .tables == 1 and .rows >= 1)'
done
expect plugin "the row written after the backup came back" '.[1].freshness == "2031-01-01T00:00:00.000Z"'
[ "${codes[*]}" = "0 0 1 1 1" ] || fail "exit codes ${codes[*]}, expected 0 0 1 1 1"
for name in wrong-key no-backup; do
  expect $name "fails, and says why" '.[0].ok == false and .[1].ok == false and all(.[]; .error | length > 20)'
done
expect bad-query "fails with the error's code, without the value it is about" \
  '.[] | select(.kind == "restore") | .ok == false and (.error | contains("22007")) and (.error | contains("value-of") | not)'
jq -rs '.[] | "      \(.kind): \(.error)"' "$WORK/wrong-key.json" "$WORK/no-backup.json" "$WORK/bad-query.json"
for name in plugin intree wrong-key no-backup bad-query; do
  expect $name "nothing was left behind" 'all(.[]; .leftovers == [])'
done
LEFT=$(k -n $SANDBOX get clusters.postgresql.cnpg.io,jobs,pods,pvc,services -o name)
[ -z "$LEFT" ] || fail "still in the sandbox: $LEFT"
[ -z "$(k -n $SANDBOX get secrets -o name | grep kn-rc- || true)" ] || fail "Secrets of a restored database are still in the sandbox"
step "the sandbox is empty again"
echo PASS
