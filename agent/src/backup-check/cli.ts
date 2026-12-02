/**
 * One restore check round from the command line, for trying the prototype
 * against a THROWAWAY cluster (docs/backup-check/prototype.md), never a real one:
 *
 *   kubectl proxy --port 8001 &
 *   K8S_API_URL=http://127.0.0.1:8001 BACKUP_CHECK=on \
 *   BACKUP_CHECK_NAMESPACE=kubernanny-restore-test \
 *   BACKUP_CHECK_TARGETS='[{"namespace":"shop","cluster":"shop-db","objectStore":"store"}]' \
 *   node dist/backup-check/cli.js
 *
 * Prints one JSON result per target and exits 1 if any failed. `--sweep`
 * only deletes what earlier runs left in the sandbox.
 */
import { KubeClient } from '../kube/kube-client';
import { loadBackupCheckConfig } from './backup-check.service';
import { remaining, runRestoreCheck, sweep } from './runner';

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
  let failed = 0;
  for (const target of config.targets) {
    const result = await runRestoreCheck(kube, target, {
      sandbox: config.sandbox,
      timeoutMs: config.timeoutMinutes * 60_000,
      pollMs: 5_000,
      log: (line) => process.stderr.write(`${new Date().toISOString()} ${line}\n`),
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    failed += result.ok ? 0 : 1;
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
