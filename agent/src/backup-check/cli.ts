/**
 * One restore check round from the command line, for trying the prototype
 * against a THROWAWAY cluster (agent/src/backup-check/README.md), never a real one:
 *
 *   kubectl proxy --port 8001 &
 *   K8S_API_URL=http://127.0.0.1:8001 BACKUP_CHECK=on \
 *   BACKUP_CHECK_NAMESPACE=kubernanny-restore-test \
 *   BACKUP_CHECK_TARGETS='[{"namespace":"shop","cluster":"shop-db","objectStore":"store"}]' \
 *   node dist/backup-check/cli.js
 *
 * Runs the catalog check and then the restore for every target, prints each
 * result as JSON and exits 1 if any failed. `--catalog-only` skips the
 * restores; `--sweep` only deletes what earlier runs left in the sandbox.
 */
import { KubeClient } from '../kube/kube-client';
import { loadBackupCheckConfig } from './backup-check.service';
import { remaining, runCatalogCheck, runRestoreCheck, sweep } from './runner';

async function main(): Promise<number> {
  const config = loadBackupCheckConfig();
  if (!config.enabled) {
    process.stderr.write('BACKUP_CHECK is not on.\n');
    return 2;
  }
  const kube = new KubeClient();
  if (process.argv.includes('--sweep')) {
    await sweep(kube, config.sandbox);
    process.stdout.write(`${JSON.stringify({ remaining: await remaining(kube, config.sandbox) })}\n`);
    return 0;
  }
  const log = (line: string) => process.stderr.write(`${new Date().toISOString()} ${line}\n`);
  const catalogOnly = process.argv.includes('--catalog-only');
  let failed = 0;
  for (const target of config.targets) {
    const catalog = await runCatalogCheck(kube, target, {
      sandbox: config.sandbox,
      timeoutMs: 5 * 60_000,
      barmanImage: config.barmanImage,
      maxAgeHours: config.maxBackupAgeHours,
      log,
    });
    process.stdout.write(`${JSON.stringify(catalog, null, 2)}\n`);
    failed += catalog.ok ? 0 : 1;
    if (catalogOnly || target.restore === false) {
      continue;
    }
    const restore = await runRestoreCheck(kube, target, {
      sandbox: config.sandbox,
      timeoutMs: ((target.restore || {}).timeoutMinutes ?? config.timeoutMinutes) * 60_000,
      pollMs: 5_000,
      backupId: catalog.newestBackup?.id,
      log,
    });
    process.stdout.write(`${JSON.stringify(restore, null, 2)}\n`);
    failed += restore.ok || restore.stage === 'skipped' ? 0 : 1;
  }
  return failed > 0 ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(2);
  },
);
