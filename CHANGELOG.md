# Changelog

Agent, chart and relay. The apps in the App Store and on Google Play have their own release notes (`fastlane/release-notes/`).

## [0.12.0](https://github.com/kubernanny/kubernanny/compare/v0.11.1...v0.12.0) (2026-12-31)


### Added

* **agent:** warn when etcd snapshots exist only on the nodes and when WAL archiving falls behind ([d47ef8d](https://github.com/kubernanny/kubernanny/commit/d47ef8d72aceffd2def2f0951a3450e7517237f5))


### Fixed

* **app:** answer Apple's encryption question in the build ([1bb99f2](https://github.com/kubernanny/kubernanny/commit/1bb99f26cf8874edbca0639f09b4cb75b150d2d2))

## [0.11.1](https://github.com/kubernanny/kubernanny/compare/v0.11.0...v0.11.1) (2026-12-27)


### Fixed

* **agent:** count only the pods that move when a node fails ([e015170](https://github.com/kubernanny/kubernanny/commit/e015170a917b853683f9b86122f847e19727868f))

## [0.11.0](https://github.com/kubernanny/kubernanny/compare/v0.10.0...v0.11.0) (2026-12-27)


### Added

* **agent:** warn when a node's operating system no longer gets updates ([19eb6b1](https://github.com/kubernanny/kubernanny/commit/19eb6b17e9540851facfb6ed49e1982afb864a6b))


### Fixed

* **agent:** bound and widen the redaction of error texts ([f3eef02](https://github.com/kubernanny/kubernanny/commit/f3eef025863fb3acf42dc20f91a204737d391cbc))
* **agent:** close ways around the restore sandbox's policies ([957433a](https://github.com/kubernanny/kubernanny/commit/957433a842190d3c92cca63722ece4817cfa014a))
* **agent:** hold the restore sandbox tighter and keep data out of errors ([317a946](https://github.com/kubernanny/kubernanny/commit/317a946a56ac1b6e7266796445ee2df616e9b92f))
* **agent:** make the backup check work in a real cluster ([8e5dcc9](https://github.com/kubernanny/kubernanny/commit/8e5dcc98b0b49996386ec4dfd4d1701740046dcd))
* **agent:** no late CronJob when the clocks go back ([d0377ab](https://github.com/kubernanny/kubernanny/commit/d0377ab79363b5d2f8b3d9f92bc4d88763bf2029))
* **agent:** redact queries with an @ and of a path alone ([be9db14](https://github.com/kubernanny/kubernanny/commit/be9db145fd74cbae2a64512ee6f4f395486f08b6))
* **agent:** redact whatever follows a question mark in a word ([226657b](https://github.com/kubernanny/kubernanny/commit/226657b88287fffe1a8ab83b7ef3c078e33d3b03))

## [0.10.0](https://github.com/kubernanny/kubernanny/compare/v0.9.0...v0.10.0) (2026-12-25)


### Added

* **agent:** find failures a broken test cluster hid ([782ddd0](https://github.com/kubernanny/kubernanny/commit/782ddd020c3816e06fca9da7caa9dd12a90249ef))
* **agent:** look up CoreDNS for known vulnerabilities ([aed638c](https://github.com/kubernanny/kubernanny/commit/aed638cb8deed6c882d5201e5487c5f50384bdef))
* **agent:** look up five more components for known vulnerabilities ([116b204](https://github.com/kubernanny/kubernanny/commit/116b20476e9ee1953be4e34e3236241a45b9836a))
* **app:** show a QR code to pair another device ([aeeb9e8](https://github.com/kubernanny/kubernanny/commit/aeeb9e85c46bc4e9dd4762575d4a39d3e276df61))
* **chart:** name Kubernetes 1.23 as the lowest version and test it ([5ec97a8](https://github.com/kubernanny/kubernanny/commit/5ec97a8c54a7463dec296adf2528e1289cdb3ede))


### Fixed

* **agent:** judge no address or CronJob from a list never read ([dba992f](https://github.com/kubernanny/kubernanny/commit/dba992f5ca2060ba0c8dae0421324e924d36ad1a))
* **agent:** newest log lines, exact deletes, and pushes that always fit ([3359073](https://github.com/kubernanny/kubernanny/commit/33590730e56ed5ea27088f1b271219684b599342))
* **agent:** say honestly when a client certificate expires ([81d7d89](https://github.com/kubernanny/kubernanny/commit/81d7d89b0abc97c875825cf216df9204eee4ce57))
* **agent:** stop missed outages and false alarms in the checks ([8e268fa](https://github.com/kubernanny/kubernanny/commit/8e268fa7e20ef537644e3eea61a5d52c5dcdd577))
* **app:** keep polling, keep clusters apart, and say when an agent is silent ([78e1106](https://github.com/kubernanny/kubernanny/commit/78e110616f9b2b149aa5636f72d1899b49c4c860))
* **ci:** keep the version check off machines with a cluster ([4ae9c74](https://github.com/kubernanny/kubernanny/commit/4ae9c74a338da165cceef42882ed4fe30ca80563))
* **relay:** bound what a peer that does not read can make the relay hold ([0f2f6a4](https://github.com/kubernanny/kubernanny/commit/0f2f6a433dc8ab143041de487dfb135ffe078d95))

## [0.9.0](https://github.com/kubernanny/kubernanny/compare/v0.8.0...v0.9.0) (2026-12-10)


### Added

* **agent:** report pods a recreated StatefulSet does not take over ([e64e429](https://github.com/kubernanny/kubernanny/commit/e64e4293ef4c377fb96cfe3d669c7f136a79bbb0))
* recreate a StatefulSet Kubernetes refuses to change (statefulset-recreate) ([b5c5209](https://github.com/kubernanny/kubernanny/commit/b5c5209c34342d95925e9b09f4d9b0c5f394d5d0))


### Fixed

* **app:** leave out action types the app does not know ([6f78c02](https://github.com/kubernanny/kubernanny/commit/6f78c02697a182e2b3f99fa15236ce05771a094c))

## [0.8.0](https://github.com/kubernanny/kubernanny/compare/v0.7.0...v0.8.0) (2026-12-08)


### Added

* **agent:** read and start CNPG backups of the barman-cloud plugin ([0d31113](https://github.com/kubernanny/kubernanny/commit/0d31113f9a7bed147395f3d9121e2b3bd5b3d3f7))

## [0.7.0](https://github.com/kubernanny/kubernanny/compare/v0.6.1...v0.7.0) (2026-12-07)


### Added

* Grafana dashboards in the app ([f97fa3b](https://github.com/kubernanny/kubernanny/commit/f97fa3b0dee74bcb828d87f2818b6a3939b4649e))


### Fixed

* **agent:** match a dashboard's regular expressions with a time limit ([cb0f84e](https://github.com/kubernanny/kubernanny/commit/cb0f84e46d814f6a264e381e4a5ebc9170431e08))
* **agent:** one time budget and one context for all dashboard patterns ([c8bf08e](https://github.com/kubernanny/kubernanny/commit/c8bf08ecf414d27819695e244cb01bf786d68573))

## [0.6.1](https://github.com/kubernanny/kubernanny/compare/v0.6.0...v0.6.1) (2026-12-03)


### Fixed

* **agent:** read Longhorn's detached-volume setting before advising it ([572f423](https://github.com/kubernanny/kubernanny/commit/572f423019d1eb5338c1cac81307c91305f42728))

## [0.6.0](https://github.com/kubernanny/kubernanny/compare/v0.5.0...v0.6.0) (2026-12-03)


### Added

* **agent:** backup check as a module, with docs on the website ([38340e7](https://github.com/kubernanny/kubernanny/commit/38340e71c6e634ab2f15ae62dcd4dc7f242c3235))
* **agent:** backup check in two stages, configurable per target ([8ead765](https://github.com/kubernanny/kubernanny/commit/8ead76564493ccbf58b3df62d5dcf5fba67e4d21))
* **agent:** explain every issue, back the 5xx share with evidence, and logs for the app ([045402e](https://github.com/kubernanny/kubernanny/commit/045402e797bcee2888c23480b50a488336b644a3))
* **agent:** explain the backup check like every other module ([8b5a8eb](https://github.com/kubernanny/kubernanny/commit/8b5a8ebe6f10e3395daa39d169aabb6cb4391a17))
* **agent:** restore check prototype for CloudNativePG, off by default ([63db7ac](https://github.com/kubernanny/kubernanny/commit/63db7ac46351e52bbc9ba351d8d6d999a0d75139))
* **agent:** what changed before an issue, node loss what-if, upgrade check, rightsizing, incident reports ([3685d9a](https://github.com/kubernanny/kubernanny/commit/3685d9afdd9255084e7422d2a12684d0455ac95f))
* **app:** "i" on every issue, its evidence, logs around a problem and of any workload ([7a2bf91](https://github.com/kubernanny/kubernanny/commit/7a2bf91c0c6fe142a20f03b68289880c949150e0))
* **app:** live notification built and checked on Android and iOS ([2ac4d11](https://github.com/kubernanny/kubernanny/commit/2ac4d11bca735f589a6bfc6429febe6d1cce2988))
* **app:** sync a waiting Argo CD app from its workload ([ba3bc04](https://github.com/kubernanny/kubernanny/commit/ba3bc0448bcf641ebcccfed1fac220eb1bbf58d2))
* insights in the app, upgrade check with component support, docs ([31d9295](https://github.com/kubernanny/kubernanny/commit/31d9295b887d4ce1fcab23556fc6943856c4a131))
* live notification of open problems (Android Live Updates, iOS Live Activity prepared) ([8c89725](https://github.com/kubernanny/kubernanny/commit/8c8972549f448323de37440037b1eb862a4214ec))
* **website:** the App Store button too ([b125bfe](https://github.com/kubernanny/kubernanny/commit/b125bfe414e199879c903ae5f2b9438db22585c9))
* **website:** the Google Play button goes live ([62da6f3](https://github.com/kubernanny/kubernanny/commit/62da6f3ac7f4290a869524e7fb785970eeba71e8))
* workloads show their revision, their Argo CD sync state, and a clearer card ([f4b8558](https://github.com/kubernanny/kubernanny/commit/f4b855847bf0cdd96cbf38984bb8434e29cd6de7))


### Fixed

* **agent:** a Longhorn volume only a CronJob mounts no longer flaps ([5b690b0](https://github.com/kubernanny/kubernanny/commit/5b690b019c2781d0dfa712570c8bbc1f396f382a))
* **agent:** the upgrade check counts Longhorn backups only under backups ([4f777cd](https://github.com/kubernanny/kubernanny/commit/4f777cd0b5a46d4c8814c792117a2964ef4176f6))
* **app:** the live notification applies only a newer state ([3a6daf2](https://github.com/kubernanny/kubernanny/commit/3a6daf2aaef7925f58acb7fac302a8d032ab43be))

## [0.5.0](https://github.com/kubernanny/kubernanny/compare/v0.4.0...v0.5.0) (2026-11-27)

Install: `helm upgrade --install kubernanny oci://ghcr.io/kubernanny/charts/kubernanny --version 0.5.0 -n kubernanny`, or `kubectl apply -f deploy/install.yaml` from the `v0.5.0` tag. From this release on, a version is cut by release-please from the conventional commits ([RELEASING.md](docs/RELEASING.md)).

### Added

- **Calmer events**: a pod's readiness and liveness failures from the moment it began shutting down are left out of the Events tab. A graceful shutdown answers 503 and then closes the port, so every rollout and scale-down used to leave warnings that were no problem; failures from before the shutdown still show. ([11583c3](https://github.com/kubernanny/kubernanny/commit/11583c3e2b343b3b6f23f404603336793a94227e))

### Fixed

- **Web UI**: locked actions read well on a phone and give the Helm values to paste as YAML, the choices of the silence and "does not apply" sheets are readable in the dark theme, and the identification sign before pushes can always be switched off. ([1937a11](https://github.com/kubernanny/kubernanny/commit/1937a11dcaf4dd329ddc7213b2dc4b799ac1a647), [54ceef6](https://github.com/kubernanny/kubernanny/commit/54ceef65b6f0142affdf0f4ef6e4e26485b1513a), [f67915b](https://github.com/kubernanny/kubernanny/commit/f67915bb1d330207fb8f824214d70071497b39c1))

## 0.4.0 (2026-11-27)

Install: `helm upgrade --install kubernanny oci://ghcr.io/kubernanny/charts/kubernanny --version 0.4.0 -n kubernanny`, or `kubectl apply -f deploy/install.yaml` from the `v0.4.0` tag. **New permission**: the agent may now delete Jobs (`job-delete`, on by default), held by the admission policy to failed Jobs of a CronJob or without owner; `actions.disabled: [job-delete]` keeps the old permissions.

### Added

- **Delete a failed Job from the app** (`job-delete`, on by default): a CronJob whose last run failed, or a failed Job nobody owns, offers to delete that Job with its pods, so the warning and alerts on it (`KubeJobFailed`) go. Only the Job the agent saw (by uid); the admission policy allows deleting failed Jobs of a CronJob or without owner, nothing else. `actions.disabled: [job-delete]` removes it and its permission. [CHECKS.md](docs/CHECKS.md#actions).
- **The app shows which actions are off, and why**: an issue lists the actions that would fit but are switched off (`unavailable`), off in the app (switch it on with one tap) or locked in the deployment, as opt-in or disabled, with the Helm values line to copy. The settings group the actions into active, switched off in the app and locked in the Helm chart. `GET /settings` names why an action is locked (`lockedBy`) and whether it is opt-in. [API.md](docs/API.md).

## 0.3.1 (2026-11-26)

### Fixed

- **The chart is signed again**: 0.3.0 was published, but its cosign signature was refused by the registry. Same chart and images as 0.3.0 otherwise; [SECURITY.md](docs/SECURITY.md) shows how to verify.

## 0.3.0 (2026-11-26): first public release

Install: `helm install kubernanny oci://ghcr.io/kubernanny/charts/kubernanny --version 0.3.0 -n kubernanny --create-namespace`, or `kubectl apply -f deploy/install.yaml` from the `v0.3.0` tag. Images: `ghcr.io/kubernanny/agent:0.3.0`, `ghcr.io/kubernanny/relay:0.3.0`.

### Added

- **An agent in your cluster** that recognises about 75 components by their images (Longhorn, Argo CD, cert-manager, CloudNativePG, Prometheus, Velero, Flux, Rook Ceph, Traefik, Trivy Operator and more, plus your own via `customComponents`), checks them every 60 seconds and on changes, and sums it up as a traffic light, a score and one sentence. [CHECKS.md](docs/CHECKS.md), [COMPONENTS.md](docs/COMPONENTS.md).
- **Core checks**: nodes, etcd, the API server, workloads, CronJobs and Jobs, rollouts, volumes, disruption budgets, autoscalers, node clocks, Kubernetes end of support and deprecated APIs still in use.
- **Security checks and updates** as hints: security posture, known vulnerabilities of the running versions from OSV (off by default), Trivy Operator's reports, available image updates (off by default). A security hint you keep on purpose is accepted in Git with a reason, by the annotation `kubernanny.io/accept` on the workload. [SECURITY-CHECKS.md](docs/SECURITY-CHECKS.md).
- **Actions bound to an open issue**: the agent offers only the action that fixes what it found (restart a crashing workload, sync or refresh an Argo CD app, start an overdue backup, uncordon a node, …), the target comes from the issue and never from the request, some actions are opt-in, and admission policies limit each write to exactly what it changes. [PERMISSIONS.md](docs/PERMISSIONS.md).
- **You decide what it looks at**: every module, action and notification can be switched off in the app or locked off in Helm, where the chart's RBAC drops the permission with it. The permissions reference is generated from the code.
- **The app** for iOS, Android and the browser: overview, issues with cause and fix, nodes, workloads, storage, network, events, backups across Longhorn, Velero, CloudNativePG and etcd, seven days of incidents that survive restarts and rollouts, seven days of CPU and RAM even without Prometheus, logs of the crashed run, home-screen widgets. English and German.
- **End to end encrypted**: every call between a device and the agent is a Noise IK handshake between the device's own key and the agent key pinned at pairing, whatever carries it. No tokens, no account. [PROTOCOL.md](docs/PROTOCOL.md).
- **Pairing** by QR code or link from the agent's log, always confirmed with the agent key's fingerprint; devices listed and revoked in the app or with `kubectl exec`.
- **The relay** (optional) for access without a VPN: the agent dials out, the relay passes sealed messages on and sees neither content nor names. A public one at relay.kubernanny.app, or run your own (Node image or Cloudflare Worker). [RELAY.md](docs/RELAY.md).
- **Notifications** to ntfy, Discord, Slack, Gotify or a webhook, with full or minimal detail, a weekly digest, silences and maintenance windows.
- **Native push** to the app, sealed per phone (the relay, Google and Apple see a token and a size), an optional sign of your own on every real push (off by default), hourly silent status pushes for the widgets, and a **dead man's switch**: the relay warns the phone when the agent or the whole cluster goes silent. [NOTIFICATIONS.md](docs/NOTIFICATIONS.md).
- **Security changes are announced**: pairing a device, revoking one, switching notifications, modules or actions off and long silences each send a notification first, naming the device; every action and log read is in the audit log.
- **A hardened deployment**: non-root, read-only file system, no Secret read but its own two, no `services/proxy`, an optional NetworkPolicy, `kubernanny_*` metrics on a separate port, a multi-arch image without npm, base pinned by digest.
- **Supply chain**: agent and relay images and the chart signed with cosign (keyless), with SBOM and provenance; CI actions pinned by commit. [SECURITY.md](docs/SECURITY.md).
- **A demo**: `DEMO=broken|warning|healthy` on the agent, the demo button in the app, and demo.kubernanny.app.
- **Reviewed**: an independent security review and a pentest before the release; what they found and what changed is summarised in [SECURITY.md](docs/SECURITY.md).

### Changed

For anyone who ran a 0.2 test build:

- **Devices pair with their own key pair** instead of a bearer token, and the admin token is gone (admin tasks run with `kubectl exec`). Pair every device again after the upgrade. [ADR 0002](docs/decisions/0002-device-keys-instead-of-tokens.md).

Earlier versions were never published.
