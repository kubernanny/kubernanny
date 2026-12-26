# Backup check

**Prototype, off by default.** Most tools tell you that a backup ran. The backup check tells you whether it **restores**: on a schedule, Kubernanny restores your CloudNativePG database from its backups into a namespace of its own, checks that the database starts and holds data, deletes everything again, and reports the result in the app and through your notification channels.

It is a prototype: every change to it runs against real databases in a throwaway cluster (CloudNativePG 1.31, both kinds of backup, an S3 server: `scripts/backup-check-e2e/run.sh`), but few real installations use it yet. Try it on a test cluster first ([Trying it out](#trying-it-out)) and tell us what happens.

## Contents

- [What it checks](#what-it-checks)
- [What it never does](#what-it-never-does)
- [What it costs](#what-it-costs)
- [Setting it up](#setting-it-up)
- [Settings per database](#settings-per-database)
- [In the app and in notifications](#in-the-app-and-in-notifications)
- [Trying it out](#trying-it-out)
- [Troubleshooting](#troubleshooting)
- [Limits of the prototype](#limits-of-the-prototype)

## What it checks

Two stages per database, each on its own schedule:

| | Catalog check | Restore |
|---|---|---|
| **What** | A short job runs `barman-cloud-backup-list` against your object store | A new CNPG `Cluster` is bootstrapped from your backups in the sandbox namespace, then a job connects to it |
| **Proves** | the backups are in the store and readable with the credentials a restore would use; how old the newest completed one is; that CNPG's last successful backup (the Cluster's status, or the source's `ObjectStore` with the plugin) matches what is really in the store | the base backup and (by default) every archived WAL segment restore; PostgreSQL starts; the restored databases hold tables (each one's count is in the result); optionally, how fresh the newest row is |
| **Fails when** | no completed backup, the newest is older than `checks.backupMaxAgeHours` (26 h), or CNPG reports a backup more than an hour newer than anything in the store | the restore does not become ready in time, CNPG gives up, the verify job fails, none of the restored databases has a table, or something is left behind after cleanup |
| **Default interval** | every 24 h | every 168 h (weekly) |
| **Cost** | seconds, a few MiB | the size of your database, see below |

What the restore does not prove: that your application can use the data (a schema migration, a missing extension), and that rows you deleted by mistake are still there. The freshness query ([settings](#settings-per-database)) narrows the first.

The row counts are PostgreSQL's own estimates (`pg_class.reltuples`, from the last `ANALYZE`, restored with the data). Counting every row exactly would read the whole database; the estimate is enough to tell "empty" from "plausible".

## What it never does

The rules are in the code (`agent/src/backup-check/plan.ts`) and each has a test:

- **It never changes the source.** The source `Cluster` is only read. Everything is created in the sandbox namespace, which must be a namespace of its own (the agent and the chart refuse a source in it).
- **It never writes to your backups.** The restored cluster has no `backup` section and no WAL archiving plugin, so it cannot upload anything, and the agent checks that again on the object it sends. Give the sandbox **read-only** credentials anyway: then even a mistake cannot write.
- **It never reads Secrets.** The object store credentials and the restored database's password reach the jobs through the kubelet (`secretKeyRef`), like for any pod. The agent itself still reads no Secret but its own two.
- **It always cleans up.** Every object it creates carries the label `app.kubernetes.io/managed-by=kubernanny-backup-check` and the run id. After every check, successful or not, it deletes them and waits until the cluster, the jobs, their pods and volumes are gone; anything still there fails the check and is named. Objects of a check that was cut off (the agent restarted mid-restore) are deleted in the first round after the agent starts again.
- **It runs one check at a time, on one pod.** Only the pod in charge (the lease holder) runs checks.

Permissions: a `Role` in the sandbox namespace only (create and delete CNPG Clusters and Jobs, list their pods and volumes, read their logs and `ObjectStore`s, its status ConfigMap), nothing cluster-wide beyond what the CNPG module already reads. `backupCheck.enabled: false` removes the Role and the namespace. On Kubernetes 1.30 and newer, two admission policies hold the agent to its own objects there: only Jobs and Clusters with the restore check's label, Jobs without a ServiceAccount token, host access or privileges, and Clusters that restore a backup and have none of their own. [PERMISSIONS.md](PERMISSIONS.md).

## What it costs

A restore needs roughly what your database needs:

- **Storage**: a volume as large as the source's (`storage.size`), for as long as the restore runs. Use `restore.storageClass` for a cheap class and `restore.maxSizeGi` to skip databases that are too large (the check then reports "skipped", so it never looks like a pass).
- **Network**: the newest base backup and all WAL since then are downloaded from your object store. Check what your provider charges for egress.
- **Time**: download plus WAL replay. A few minutes for a few GiB on a homelab; `restore.recoverTo: backup-end` stops after the base backup and skips the replay (faster, but leaves the WAL archive untested).
- **CPU and memory**: one PostgreSQL instance with small requests (100m, 512Mi) and a 2Gi memory limit; `restore.resources` changes both. Set a `window` outside your nightly backups and batch jobs.

## Setting it up

1. **Choose the sandbox namespace.** The chart creates `kubernanny-restore-test` (`backupCheck.namespace`, `createNamespace`). Put nothing else in it.
2. **Give the sandbox read-only access to your backups.** Create an access key for your bucket that can only list and read, then, in the sandbox namespace:
   - **In-tree backups** (`spec.backup.barmanObjectStore`, CNPG up to 1.31): a Secret with the **same keys** as the one your Cluster uses (e.g. `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`), named in `credentialsSecret`. Destination and endpoint are taken from the source.
   - **barman-cloud plugin** (`ObjectStore`): an `ObjectStore` with the same `destinationPath` and endpoint and the read-only Secret, named in `objectStore`.
3. **Pull secrets.** If your PostgreSQL image is private (e.g. your own PostGIS build), copy its pull secret into the sandbox. The check uses the source's `imageName` and `imagePullSecrets` unless you set `image` and `imagePullSecrets`.
4. **Switch it on** in your values:

```yaml
timezone: Europe/Berlin
backupCheck:
  enabled: true
  targets:
    - namespace: default
      cluster: app-db
      credentialsSecret: app-db-backup-readonly
      restore:
        maxSizeGi: 100
      window: "10:00-14:00"
```

5. **Wait for the first round.** The agent looks for due checks every 15 minutes, starting 5 minutes after it starts. The module "Backup check" in the app shows the result; the agent's log has one line per check.

The catalog check of an in-tree source runs your PostgreSQL image, which must contain `barman-cloud` (CNPG's `system` images do, and in-tree backups need it anyway). For a plugin source it runs `backupCheck.barmanImage`, the plugin's sidecar image. Only S3-compatible stores are supported for now.

## Settings per database

Each entry of `backupCheck.targets`:

| Key | Default | |
|---|---|---|
| `namespace`, `cluster` | required | the source `Cluster`, only read |
| `credentialsSecret` | the source's Secret name | in-tree source: Secret in the sandbox with the same keys |
| `objectStore` | | plugin source: `ObjectStore` in the sandbox |
| `serverName` | from the source | the server name in the object store |
| `catalog.intervalHours` | 24 | `catalog: false` switches the catalog check off |
| `restore.intervalHours` | 168 | `restore: false` switches restores off for this database |
| `restore.timeoutMinutes` | `backupCheck.timeoutMinutes` (60) | restore and verify must end within this |
| `restore.storageClass` | the source's | |
| `restore.maxSizeGi` | none | skip the restore above this volume size |
| `restore.resources` | requests 100m / 512Mi, limit 2Gi | of the restored instance |
| `restore.recoverTo` | `latest` | `backup-end`: only up to the newest base backup |
| `storageSize` | the source's | size of the restored volume |
| `window` | any time | `"HH:MM-HH:MM"` in the agent's `timezone`, may wrap midnight |
| `image`, `imagePullSecrets` | the source's | for the restore and the catalog job |
| `freshness` | none | `{ database, sql }`: a query returning one timestamp, e.g. `select max(created_at) from orders`; the result shows how fresh the restored data is |

A failed check is not retried before its interval is over: a restore that fails tonight would fail again in an hour and only cost the cluster twice. Results are kept in the ConfigMap `kubernanny-backup-check` in the sandbox, so a restart of the agent does not start every check again.

PostgreSQL refuses to replay WAL into an instance whose `max_connections`, `max_worker_processes`, `max_wal_senders`, `max_prepared_transactions` or `max_locks_per_transaction` is lower than the source's. The restore copies these from the source; nothing else (no `shared_buffers`, no synchronous replication), so it stays small.

## In the app and in notifications

The module **Backup check** shows each database with its last successful restore (when, how long, how many tables), the newest backup in the store and, with `freshness`, the age of the newest data.

| Issue | Severity | When |
|---|---|---|
| `backup-check/<ns>/<cluster>/restore` | critical | the restore failed: a backup that does not restore is data at risk |
| `backup-check/<ns>/<cluster>/restore` | warning | skipped (above `maxSizeGi`), not possible (configuration), or something was left behind |
| `backup-check/<ns>/<cluster>/catalog` | warning | the catalog check failed |
| `backup-check/<ns>/<cluster>/restore-age` | warning | the last successful restore is older than two intervals |
| `backup-check/<ns>/<cluster>/restore-ok` | hint | with `backupCheck.successHint: true`: after every successful restore |

Issues are notified like any other ([NOTIFICATIONS.md](NOTIFICATIONS.md)): after five minutes, again when they turn critical, and when they are resolved, so a restore that works again sends "resolved". Hints never notify and never change the light.

**Switching it off**: in the app, switch the module "Backup check" off to pause the checks (the last results stay visible); in Helm, `backupCheck.enabled: false` removes everything, the permissions included.

## Trying it out

On a **throwaway** cluster (kind, k3d, minikube), never on the one you care about:

1. Install CloudNativePG 1.30 or newer and, for the plugin source, cert-manager and the barman-cloud plugin.
2. `kubectl apply -f agent/src/backup-check/testbed.yaml`: an S3 server, one source per backup kind with some rows, and the sandbox with its read-only access.
3. Wait for both sources to be ready, then take a backup of each (`kubectl cnpg backup …`, or a `Backup` object; for the plugin source with `method: plugin`).
4. Run one round from your machine, against the test cluster:

```sh
cd agent && npm ci && npm run build
kubectl proxy --port 8001 &
K8S_API_URL=http://127.0.0.1:8001 BACKUP_CHECK=on \
BACKUP_CHECK_TARGETS='[{"namespace":"shop","cluster":"shop-db","objectStore":"shop-store"},{"namespace":"legacy","cluster":"legacy-db","credentialsSecret":"legacy-readonly"}]' \
node dist/backup-check/cli.js
```

It prints one JSON result per check and exits with 1 if any failed. `--catalog-only` skips the restores; `--sweep` only deletes what earlier runs left in the sandbox. Afterwards `kubectl -n kubernanny-restore-test get all,pvc` should show nothing but the status ConfigMap (the CLI does not write it; the agent does).

## Troubleshooting

| Result | Look at |
|---|---|
| `restore not ready within … (last phase: …) (…)` | the second bracket is the last error of the restore itself, if its container ended with one. Otherwise `kubectl -n kubernanny-restore-test logs -l cnpg.io/cluster` while it runs (raise `timeoutMinutes` to have time); often credentials, the endpoint, or `serverName` |
| `job kn-cat-… failed: …` | the reason is the container's last error or what kept it from starting: no `barman-cloud` in the image, wrong credentials, or the bucket is not reachable from the sandbox (NetworkPolicy) |
| `job kn-rc-…-verify failed: verify: ERROR: 42P01` | a query failed, usually `freshness.sql`; look the code up in PostgreSQL's [error codes](https://www.postgresql.org/docs/current/errcodes-appendix.html) (`42P01`: no such table). The text is left out, since it can quote your data |
| `CNPG reports a backup at …, but the newest in the object store ended …` | the Cluster and the sandbox point at different paths, or a lifecycle rule deletes backups |
| `the restored databases contain no tables` | the restore reached an empty point (an old base backup, `recoverTo: backup-end` before the first data), or the data lives in the `postgres` database, which is skipped |
| `left behind: PersistentVolumeClaim/…` | a finalizer that does not finish (storage driver); delete it by hand (`kubectl -n kubernanny-restore-test get pvc`) |
| skipped | above `restore.maxSizeGi`, on purpose |

## Limits of the prototype

- CloudNativePG only, S3-compatible object stores only. Longhorn volumes, Velero and etcd snapshots are not restored (yet).
- Verified with CloudNativePG 1.31, the barman-cloud plugin 0.16 and one S3 server (RustFS), with small databases. Other object stores, private images and large databases are yours to try first; an in-tree source needs `barman-cloud` in its image.
- Volume snapshot backups (`method: volumeSnapshot`) are not supported.
- One check at a time: many large databases with short intervals can queue up behind each other.
