#!/usr/bin/env bash
# Installs the chart in a real single-node cluster (k3s) of one Kubernetes version and checks that the agent
# works there: every API it reads is served, every view answers, no module fails, an action goes through, and
# the admission policies hold where the version has them.
#
#   sudo scripts/kubernetes-versions/run.sh <k3s binary> [image.tar]
#
# With UPGRADE_FROM=0.6.0 (a released version) that one is installed first, a device paired and something
# switched off and silenced; then comes the upgrade to this chart, and everything must still be there. After
# that a `helm rollback` and the upgrade again. Needs node and the built protocol package (cd protocol && npm run build).
#
# image.tar: a `docker save` archive holding $IMAGE (repository:tag); without one, the image is pulled.
# Needs root (k3s), helm, kubectl, jq. Starts its own k3s in a temporary directory and stops it again. k3s and
# the kubelet share fixed paths on a host, so it refuses to start on a machine that already runs Kubernetes.
set -euo pipefail
K3S=$(readlink -f "$1")
ARCHIVE=${2:-}
IMAGE=${IMAGE:-}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PORT=${PORT:-16443}
UPGRADE_FROM=${UPGRADE_FROM:-}
RELEASED=oci://ghcr.io/kubernanny/charts/kubernanny
# Cleaning up unmounts what lies below these paths: with a cluster of someone else, its volumes.
if awk '$2 ~ "^/run/k3s/|^/var/lib/kubelet/"{found=1} END{exit !found}' "${MOUNTS:-/proc/mounts}" ||
  pgrep -x 'k3s|k3s-server|k3s-agent|rke2|kubelet|k0s|microk8s' >/dev/null; then
  echo "This machine already runs Kubernetes (or has volumes of it mounted). Run this on another one." >&2
  exit 2
fi
WORK=$(mktemp -d)
export KUBECONFIG="$WORK/kubeconfig"
SERVER=
FORWARD=

cleanup() {
  code=$?
  if [ $code -ne 0 ]; then
    echo "--- failed, last lines of the agent and of k3s"
    k get pods -A 2>/dev/null || true
    k -n kubernanny describe pods 2>/dev/null | tail -20 || true
    k -n kubernanny logs deploy/kubernanny --tail=30 2>/dev/null || true
    tail -15 "$WORK/k3s.log" | cut -c1-400
  fi
  if [ -n "$FORWARD" ]; then kill "$FORWARD" 2>/dev/null || true; fi
  if [ -n "$SERVER" ]; then
    kill "$SERVER" 2>/dev/null || true
    wait "$SERVER" 2>/dev/null || true
    # k3s leaves its pods running on purpose; these are the ones started from this directory.
    pkill -9 -f "$WORK/data" 2>/dev/null || true
    sleep 1
    awk -v d="$WORK" '$2 ~ "^/run/k3s/|^/var/lib/kubelet/pods/" || index($2, d) == 1 {print $2}' /proc/mounts | sort -r | xargs -r umount -l 2>/dev/null || true
  fi
  rm -rf "$WORK" 2>/dev/null || true
  exit $code
}
trap cleanup EXIT

k() { kubectl "$@"; }
step() { echo "ok    $*"; }
fail() { echo "FAIL  $*"; exit 1; }
# until_ok <seconds> <what> <command...>
until_ok() {
  local end=$((SECONDS + $1)) what=$2; shift 2
  until "$@" >/dev/null 2>&1; do [ $SECONDS -lt $end ] || fail "$what"; sleep 2; done
  step "$what"
}

if [ -n "$ARCHIVE" ]; then
  mkdir -p "$WORK/data/agent/images"
  cp "$ARCHIVE" "$WORK/data/agent/images/"
fi
# shellcheck disable=SC2086
"$K3S" server --data-dir "$WORK/data" --write-kubeconfig "$KUBECONFIG" --https-listen-port "$PORT" \
  --disable traefik,servicelb,metrics-server,local-storage ${K3S_ARGS:-} >"$WORK/k3s.log" 2>&1 &
SERVER=$!
node_ready() { k get nodes --no-headers | grep -qw Ready; }
until_ok 180 "the node is ready" node_ready
VERSION=$(k get --raw /version | jq -r .gitVersion)
MINOR=$(echo "$VERSION" | cut -d. -f2)
echo "      Kubernetes $VERSION"

# What the agent reads by a fixed version. A path that is gone answers 404, which the agent takes for
# "not installed", so a check would go quiet instead of failing: hence this list.
for path in apis/apps/v1/deployments apis/batch/v1/jobs apis/batch/v1/cronjobs apis/networking.k8s.io/v1/ingresses \
  apis/storage.k8s.io/v1/storageclasses apis/policy/v1/poddisruptionbudgets apis/autoscaling/v2/horizontalpodautoscalers \
  apis/coordination.k8s.io/v1/leases; do
  k get --raw "/$path?limit=1" >/dev/null 2>&1 || fail "the API server does not serve /$path"
done
step "every built-in API the agent reads is served"

# --- What someone has set up before an upgrade, and must find again after it.
AGENT=http://127.0.0.1:18080
device() { node "$ROOT/scripts/kubernetes-versions/device.mjs" "$@"; }
# A port-forward ends with the pod behind it, so every rollout gets a new one, once the old pod is gone:
# helm does not wait for that, and the service still leads to it.
one_pod() { [ "$(k -n kubernanny get pods -l app.kubernetes.io/name=kubernanny --no-headers | wc -l)" = 1 ]; }
forward() {
  until_ok 60 "one agent runs" one_pod
  if [ -n "$FORWARD" ]; then kill "$FORWARD" 2>/dev/null || true; wait "$FORWARD" 2>/dev/null || true; fi
  k -n kubernanny port-forward svc/kubernanny 18080:80 >/dev/null 2>&1 &
  FORWARD=$!
  until_ok 30 "the agent answers over HTTP" curl -sf "$AGENT/api/identity"
}
running() { device GET /info "$WORK/device.json" | jq -r .agentVersion; }
silenced() { device GET /status "$WORK/device.json" | jq -e --rawfile id "$WORK/silenced" '[.. | objects | select(.id? == $id and .silencedUntil?)] | length > 0'; }
set_up() {
  local banner
  k create namespace old >/dev/null
  k -n old create deployment silenced --image=registry.invalid/silenced:1 >/dev/null
  banner=$(k -n kubernanny exec deploy/kubernanny -- node dist/cli.js pair) || fail "no pairing code"
  forward
  device pair "$AGENT" "$WORK/device.json" <<<"$banner" >/dev/null || fail "pairing with $UPGRADE_FROM"
  device POST /settings "$WORK/device.json" '{"modules":{"volumes":false},"actions":{"restart":false}}' >/dev/null || fail "settings of $UPGRADE_FROM"
  printf %s pods/old/Deployment/silenced >"$WORK/silenced"
  found() { device POST /status/refresh "$WORK/device.json" | jq -e --rawfile id "$WORK/silenced" '[.. | objects | select(.id? == $id)] | length > 0'; }
  until_ok 180 "a broken deployment is found by $UPGRADE_FROM" found
  device POST "/issues/silence?issue=$(jq -rR @uri "$WORK/silenced")&hours=168" "$WORK/device.json" >/dev/null || fail "silencing in $UPGRADE_FROM"
  # Problems shorter than notifications.notifyAfterSeconds do not count, so the history shows it a little later.
  recorded() { device GET /incidents "$WORK/device.json" >"$WORK/incidents.json" && jq -e '.incidents | length > 0' "$WORK/incidents.json"; }
  until_ok 120 "the issue is in the history of $UPGRADE_FROM" recorded
  k -n kubernanny get secret kubernanny-identity -o json | jq -S .data >"$WORK/identity"
  step "$(running): a device is paired, a module and an action are off, an issue is silenced"
}
# still_there <what happened> <expected version>
still_there() {
  forward
  [ "$(running)" = "$2" ] || fail "$1: the agent is $(running), not $2"
  k -n kubernanny get secret kubernanny-identity -o json | jq -S .data | cmp -s - "$WORK/identity" || fail "$1: the agent has a new key"
  device GET /settings "$WORK/device.json" >"$WORK/settings.json"
  jq -e '(.modules[] | select(.id == "volumes").state == "off") and (.actions[] | select(.type == "restart").state == "off")' "$WORK/settings.json" >/dev/null ||
    fail "$1: something switched off is on again"
  until_ok 120 "$1: the silenced issue is still silenced" silenced
  # The same episode, open since the same moment: not a second one, and not started over.
  device GET /incidents "$WORK/device.json" >"$WORK/after.json"
  jq -e --slurpfile before "$WORK/incidents.json" --rawfile id "$WORK/silenced" '
    def episodes: [.incidents[] | select(.issueId == $id) | {start, end}];
    (episodes | length == 1) and episodes == ($before[0] | episodes)' "$WORK/after.json" >/dev/null || fail "$1: the history lost the episode of the silenced issue"
  step "$1: device, key, switches, silence and history are still there"
}
# ---

set -- --set-string clusterName=versions
if [ -n "$IMAGE" ]; then set -- "$@" --set "image.repository=${IMAGE%:*}" --set-string "image.tag=${IMAGE##*:}"; fi
set -- --set 'actions.enabled={job-rerun,force-delete-terminating,pvc-expand,statefulset-recreate}' "$@"
VALUES=(--set networkPolicy.enabled=true --set ingress.enabled=true --set ingress.host=kubernanny.example)
if [ -n "$UPGRADE_FROM" ]; then
  helm install kubernanny "$RELEASED" --version "$UPGRADE_FROM" -n kubernanny --create-namespace --wait --timeout 240s \
    --set-string clusterName=versions --set notifications.notifyAfterSeconds=20 "${VALUES[@]}" >/dev/null || fail "helm install of $UPGRADE_FROM"
  set_up
  # As docs/IN-CLUSTER.md says: the values given at the install stay. New here: action types the old one may not know.
  helm upgrade kubernanny "$ROOT/deploy/helm/kubernanny" -n kubernanny --reset-then-reuse-values --wait --timeout 240s "$@" >"$WORK/notes.txt" ||
    fail "helm upgrade from $UPGRADE_FROM"
  NOW=$(sed -n 's/^appVersion: "\(.*\)".*/\1/p' "$ROOT/deploy/helm/kubernanny/Chart.yaml")
  still_there "after the upgrade from $UPGRADE_FROM" "$NOW"
  helm rollback kubernanny 1 -n kubernanny --wait --timeout 240s >/dev/null || fail "helm rollback to $UPGRADE_FROM"
  still_there "after the rollback to $UPGRADE_FROM" "$UPGRADE_FROM"
  helm rollback kubernanny 2 -n kubernanny --wait --timeout 240s >/dev/null || fail "helm upgrade after the rollback"
  still_there "after upgrading again" "$NOW"
  device POST /settings "$WORK/device.json" '{"modules":{"volumes":true},"actions":{"restart":true}}' >/dev/null || fail "switching on again"
  k delete namespace old --wait=false >/dev/null
else
  helm install kubernanny "$ROOT/deploy/helm/kubernanny" -n kubernanny --create-namespace --wait --timeout 240s \
    "${VALUES[@]}" "$@" >"$WORK/notes.txt" || fail "helm install"
fi
step "the chart installs and the agent gets ready"
if [ "$MINOR" -ge 30 ]; then
  [ "$(k get validatingadmissionpolicies -o name | grep -c kubernanny)" -gt 0 ] || fail "no admission policy on $VERSION"
  step "the admission policies are installed"
else
  grep -q 'no ValidatingAdmissionPolicy' "$WORK/notes.txt" || fail "the notes do not say that the admission policies are missing"
  step "no admission policies before 1.30, and the notes say so"
fi

# The agent's own API, as its admin command reaches it: over the socket inside the pod.
api() { # METHOD path
  k -n kubernanny exec deploy/kubernanny -- node -e '
    const [method, path] = process.argv.slice(1);
    const req = require("node:http").request(
      { socketPath: "/tmp/kubernanny.sock", method, path: `/api${path}`, headers: { "x-kubernanny-principal": "admin" } },
      (res) => { process.stderr.write(`${res.statusCode}\n`); process.exitCode = res.statusCode < 300 ? 0 : 1; res.pipe(process.stdout); });
    req.on("error", (e) => { console.error(e.message); process.exitCode = 1; });
    req.end();' "$1" "$2" 2>"$WORK/api.err"
}
for path in /info /status /nodes /workloads /resilience /rightsizing /upgrade-check /storage /network /events /incidents /backups /history; do
  api GET "$path" >"$WORK/out.json" || fail "GET $path: $(tail -1 "$WORK/api.err")"
  jq -e . "$WORK/out.json" >/dev/null || fail "GET $path is not JSON"
done
step "every view answers"
k -n kubernanny exec deploy/kubernanny -- node dist/cli.js pair >"$WORK/pair.txt" || fail "no pairing code"
grep -q 'kubernanny' "$WORK/pair.txt" || fail "no pairing code: $(head -3 "$WORK/pair.txt")"
step "a pairing code is made"
[ -n "$(k -n kubernanny get lease kubernanny -o jsonpath='{.spec.holderIdentity}')" ] || fail "nobody holds the lease"
step "the agent holds its lease"

# A deployment whose image does not exist: found, and restarted through the agent.
k create namespace shop >/dev/null
k -n shop create deployment broken --image=registry.invalid/broken:1 >/dev/null
broken() { api POST /status/refresh | jq -er '[.. | objects | select(.id? and .actions?) | select(any(.actions[]; .type == "restart" and .name == "broken"))][0].id' >"$WORK/issue"; }
until_ok 180 "a broken deployment is found" broken
api POST "/actions/restart?issue=$(jq -rR @uri "$WORK/issue")" >/dev/null || fail "restart: $(tail -1 "$WORK/api.err")"
[ -n "$(k -n shop get deployment broken -o jsonpath='{.spec.template.metadata.annotations.kubectl\.kubernetes\.io/restartedAt}')" ] || fail "restart changed nothing"
step "the restart action goes through"
if [ "$MINOR" -ge 30 ]; then
  if k --as=system:serviceaccount:kubernanny:kubernanny -n shop patch deployment broken --type=merge -p '{"spec":{"replicas":3}}' 2>"$WORK/deny"; then
    fail "the agent's ServiceAccount may scale a deployment"
  fi
  grep -qi 'ValidatingAdmissionPolicy' "$WORK/deny" || fail "refused, but not by the policy: $(cat "$WORK/deny")"
  step "the admission policy refuses anything else on the deployment"
fi

api GET /status >"$WORK/status.json"
BAD=$(jq -r '.modules[]? | select(.status == "error" or .error != null) | "\(.id): \(.error // .summary)"' "$WORK/status.json")
[ -z "$BAD" ] || fail "modules with an error: $BAD"
k -n kubernanny logs deploy/kubernanny >"$WORK/agent.log"
if grep -iE 'forbidden|is not allowed|HTTP 4[0-9][0-9]' "$WORK/agent.log"; then fail "the agent was refused something"; fi
step "no module fails, nothing was refused"
echo "PASS  $VERSION"
