# What stays stable

From 1.0 on, versions follow [Semantic Versioning](https://semver.org): you can take every 1.x update without changing anything on your side. This page says what "anything" covers. Until 1.0 is out it describes what 0.x already keeps to.

A list of every name meant here is in the repository (`agent/src/testing/stable-surface.json`), and a test fails when one of them disappears.

## Stable

Gone, renamed or with another meaning only in a new major version:

| What | Where it is described |
|---|---|
| **Helm values**: names, types and what they do. A default may change in a minor version if that needs no action from you and grants the agent no new permission; the changelog says so. | [CONFIGURATION.md](CONFIGURATION.md#helm-values) |
| **Environment variables**, for installs without the chart | [CONFIGURATION.md](CONFIGURATION.md) |
| **Ids of modules and action types**, as used in `checks.disabled`, `actions.enabled` and `actions.disabled`. The agent refuses to start on an id it does not know, so a removed one would break an update. | [CHECKS.md](CHECKS.md) |
| **What the agent stores**: a newer agent reads what an older one wrote. Paired devices, the agent's key, switches, silenced problems and the history survive an update. | [IN-CLUSTER.md](IN-CLUSTER.md#what-it-stores) |
| **The way the app and the agent talk**: the encrypted protocol, the relay's frames, pairing links, and the routes, fields and error codes of the API | [PROTOCOL.md](PROTOCOL.md), [API.md](API.md) |
| **Prometheus metrics**: names and labels | [API.md](API.md) |
| **Permissions**: an update never gives the agent a new right to change something in your cluster unless you switch it on. New read permissions can come with a minor version when a new check needs them; the changelog names them. | [PERMISSIONS.md](PERMISSIONS.md) |

New values, fields, routes, codes, modules and metrics can come with any minor version. Whoever reads the API ignores what they do not know.

## App and agent need not match

The apps and the agent are released separately, and phones update by themselves. Every 1.x app works with every 1.x agent, in both directions: what the older side does not know is simply not shown. The app says when your agent is older than the one it knows.

An agent and a relay of different 1.x versions work together the same way.

## Not covered

- **What the checks find.** New checks, better thresholds and fewer false alarms are the point of an update, so the health score and the number of problems can change with any version.
- **Issue ids.** They stay the same from run to run and are meant to stay the same across updates, but a fix may change how a problem is grouped. A problem you silenced then shows up once more.
- **Texts**: titles, causes, notifications and log lines. Match on ids and codes, never on text.
- **Prototypes**: whatever the documentation calls a prototype, today the [backup check](BACKUP-CHECK.md) with its values, variables and issues.
- **The admin API inside the pod** (its socket and the routes only the command line uses) and the code itself: there is no library to build on.
- **Images other than a release**: `:edge` and the dated tags.

## Kubernetes versions

The chart's `kubeVersion` names the lowest one, and CI installs every change on it and on a current one. Raising the lowest version is a minor release, announced in the changelog: the chart refuses to install on an older cluster, and the agent you have keeps running.

## Going back

`helm rollback` to the version before works, and keeps devices, switches, silenced problems and history. What a newer version stored in addition is lost once the older one writes the same object. Going back over a major version is not covered.

## How it is tested

CI installs a released version in a real cluster, pairs a device, switches a check and an action off, silences a problem, then updates to the current state, goes back and updates again. After each step the device, the agent's key, the switches, the silence and the history must still be there (`scripts/kubernetes-versions/run.sh` with `UPGRADE_FROM`).

Every field the released app reads is held as well: `agent/drift/released-agent.model.ts` is that app's copy of the API, and the agent no longer compiles its check (`npm run typecheck`) once a field is renamed, retyped or gone, even when today's app was changed along with it.
