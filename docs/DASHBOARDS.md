# Grafana dashboards

The app can show your Grafana dashboards: a "Dashboards" tab with a search, the ones you star on top, and each dashboard drawn by the app itself. The agent reads them from Grafana inside the cluster, so it also works through the [relay](RELAY.md), without your phone reaching Grafana. Off by default.

## Contents

- [Set it up](#set-it-up)
- [What the app draws](#what-the-app-draws)
- [What a device can see](#what-a-device-can-see)
- [When it does not work](#when-it-does-not-work)

## Set it up

1. In Grafana, under Administration, Users and access, Service accounts: add one with the role **Viewer** and create a token for it.
2. Put the token into a Secret next to the agent:

   ```sh
   kubectl -n kubernanny create secret generic kubernanny-grafana --from-literal=GRAFANA_TOKEN=glsa_…
   ```

3. Switch it on in the chart's values:

   ```yaml
   dashboards:
     enabled: true
     url: http://monitoring-grafana.monitoring.svc:80
     existingSecret: kubernanny-grafana
     only: [shop-api, nodes]   # optional: the part after /d/ in a dashboard's address
   ```

| Helm value | Environment | |
|---|---|---|
| `dashboards.enabled` | `DASHBOARDS=on` | the switch; the app cannot turn it on |
| `dashboards.url` | `DASHBOARDS_URL` | Grafana inside the cluster (`http://…svc`) or https. Empty: the detected Grafana, asked without a token, which works only with anonymous access |
| `dashboards.existingSecret` | `GRAFANA_TOKEN` | the Secret with the token; needs `dashboards.url` |
| `dashboards.only` | `DASHBOARDS_ONLY` | the dashboards to offer, by uid; empty: every one the token can see |

A new token in the Secret counts after a restart of the agent. With `networkPolicy.egress.enabled`, Grafana must be in `networkPolicy.monitoringNamespace`.

"Open in Grafana" on a dashboard appears when Grafana's address for the phone is known: `logs.grafanaUrl`, else its detected ingress.

## What the app draws

| | |
|---|---|
| **Data sources** | Prometheus (and what speaks its API under that type, e.g. VictoriaMetrics or Mimir) and metric queries of Loki |
| **Panels** | time series (stacked too), stat, gauge, bar gauge, pie chart (as bars), table, text (without its formatting) |
| **Around them** | rows, units, decimals, value mappings, thresholds, legends, overrides by name, regex or query; for tables also merge, organize, join and the stored sorting |
| **Variables** | query (`label_values`, `query_result`), custom, interval, data source; one value or all at a time. Text boxes keep their stored value |
| **Time** | the last 1 h, 6 h, 24 h or 7 days; refreshed every minute while open |

Everything else (heatmaps, log panels, SQL, expressions, other transformations) appears with its title and a note: rather no panel than one with other numbers than Grafana shows. A repeated panel or row is shown once, with all chosen values in it. Tables always show the latest value per row.

## What a device can see

Dashboards can show more than the state of a cluster: revenue, user names in labels. With dashboards on, every paired device, a lost phone included, sees all that `dashboards.only` names, or all that the token can see. So name the dashboards, or give the service account access to one folder only.

- **No queries from the phone.** A request names a dashboard, a panel, a time range and values of variables. The agent takes the queries from the dashboard as Grafana has it, and a variable's value only when it was one of those on offer.
- **The token stays in the agent.** It is sent only to `dashboards.url`, never to a Grafana that was merely detected (detection goes by image, and any pod could carry that one), and never along a redirect.
- **Grafana decides.** Queries run through Grafana with the Viewer role, so its folder and data source permissions hold.
- Every opened dashboard is in the agent's log with the device.

## When it does not work

| The app says | |
|---|---|
| no "Dashboards" tab | `dashboards.enabled` is off, the agent is older than 0.7.0, or there is neither `dashboards.url` nor a detected Grafana |
| "Grafana refuses access" | the token is wrong, expired or of a service account without the Viewer role; without a token, anonymous access is off |
| "Grafana does not answer as expected" | `dashboards.url` is wrong, redirects (use the in-cluster address, not one behind a login page) or is blocked by a NetworkPolicy; the reason is in the agent's log |
| a dashboard is missing | it is not in `dashboards.only`, or the service account cannot see its folder |
