# Logs

Kubernanny shows logs where they help with a problem, and, if you switch it on, of any workload with a search. It is not a log platform: no saved queries, no live tail. For those, Grafana stays the tool, and Kubernanny links into it. Grafana's dashboards have a page of their own: [DASHBOARDS.md](DASHBOARDS.md).

## Contents

- [Three ways to logs](#three-ways-to-logs)
- [Where the lines come from](#where-the-lines-come-from)
- [Open in Grafana](#open-in-grafana)
- [Switches](#switches)
- [What a device can read](#what-a-device-can-read)

## Three ways to logs

| | Where in the app | What it shows | On by default |
|---|---|---|---|
| **Logs of the crashed run** | the "Logs" button of a crashing workload, a failed Job, CloudNativePG, etcd | the last 300 lines of the one pod the issue names, for a crash loop those of the run before the crash ([API.md](API.md#get-logsissueissue-idindexn)) | yes (`logs` action) |
| **Logs around the problem** | "Logs around the problem" on an issue that names pods: the ones above, and the 5xx share of an ingress route, whose backend pods it names | the pods of the issue, from 10 minutes before the problem to now; search text, errors only or warnings and errors, older lines page by page | yes (`logs.context`) |
| **Logs of a workload** | Workloads tab, open a workload, "Logs" | any workload's pods, over 15 minutes to 24 hours, with the same search and filters | **no** (`logs.browse`) |

Lines are shown with their local time, the pod when there are several, and their level. JSON lines (`{"level":"info","message":…}`, pino's numeric levels, `msg`) show their message and are coloured by their level; logfmt (`level=warn`) and plain lines by the first level word in them.

## Where the lines come from

- **Loki**, when the agent finds one: `logs.lokiUrl`, else the detected Loki (its `-gateway` service on port 80 when there is one, else the service on 3100). Loki also has the lines of pods that are gone, and searches on its side (`|~ "(?i)…"`). The agent asks for the streams labelled `namespace` and `pod`, which is what Promtail, Grafana Alloy and the Loki Helm chart's defaults use.
- **The kubelet**, through the API server, without Loki: the running containers' logs since the start of the window (at most the newest 5000 lines and 512 KiB per container, at most 10 pods per request). What a restarted container wrote before its last restart is not there; for that, the crash's own "Logs" button reads the previous run.

The app says which source a page came from. With `networkPolicy.egress.enabled`, the agent reaches Loki only in the monitoring namespace (`networkPolicy.monitoringNamespace`); a Loki elsewhere needs `logs.lokiUrl` and an egress rule of your own.

## Open in Grafana

With Grafana's address known, every issue that names pods also offers "Open in Grafana": Explore with a Loki query for those pods (`{namespace="…", pod=~"…"}`) from 10 minutes before the problem to now. The address is `logs.grafanaUrl`, else the first address of the detected Grafana's ingress; the data source is `logs.grafanaLokiDatasource` (`loki` by default; its uid, or its name). The link uses Grafana 10's Explore format.

The agent never calls Grafana for this: it only hands the address to the app, which opens it in the browser. So it works only where your phone reaches Grafana (VPN, ingress), and only with Grafana and a Loki data source installed. Without Grafana there is no link; the logs in the app work without it.

## Switches

| Helm value | Default | |
|---|---|---|
| `logs.context` | `true` | `false`: no logs around problems (env `LOGS_CONTEXT=off`). The crash's own "Logs" button stays (it is the `logs` action) |
| `logs.browse` | `false` | `true`: logs of any workload, with search (env `LOGS_BROWSE=on`) |
| `logs.lokiUrl` | `""` | Loki's query API when it is not found by itself (in-cluster `http://…svc` or https) |
| `logs.grafanaUrl` | `""` | Grafana as the phone reaches it, for "Open in Grafana" |
| `logs.grafanaLokiDatasource` | `loki` | uid (or name) of Grafana's Loki data source |
| `actions.disabled: [logs]` | | no logs at all: the agent loses `get` on `pods/log`, and every route above answers 403 |

The switches are the deployment's: the app cannot turn them on. The app shows only what is on (`GET /api/logs/features`, [API.md](API.md#logs-around-problems-and-of-workloads)).

## What a device can read

Logs often hold more than they should: tokens in URLs, e-mail addresses, request bodies. So:

- **Around a problem** a device reads the pods the issue names, as with the crash's "Logs" button: the agent takes them from its own inventory, never from the request. For the 5xx share of a route, the route's name comes from Prometheus, which any pod in the cluster could imitate; it only chooses among the Services and Ingresses that exist, so at worst it points at the pods of another real Service.
- **With `logs.browse`** any paired device, a lost phone included, can read every pod's logs for the last day. Leave it off unless everyone with a paired device may see them, and revoke a lost device at once ([SECURITY.md](SECURITY.md#revoking-a-device)).
- Every read is in the agent's audit log with the device, the workload or issue, and the search text.
