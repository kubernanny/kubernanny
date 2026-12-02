import { int, parseSwitch } from '../config';
import type { KubeClient } from '../kube/kube-client';
import { KubeError } from '../kube/kube-client';
import { Logger } from '../logger';
import { RestoreCheckResult, RestoreTarget } from './plan';
import { runRestoreCheck, sweep } from './runner';

/**
 * Restore check settings (prototype). Off unless BACKUP_CHECK=on; the Helm
 * chart sets these from `backupCheck.*` and creates the sandbox namespace
 * with a Role that reaches nothing else.
 */
export interface BackupCheckConfig {
  enabled: boolean;
  sandbox: string;
  targets: RestoreTarget[];
  intervalHours: number;
  timeoutMinutes: number;
  /** A restore check older than this counts as missing (for the app, docs/backup-check/ux.md). */
  maxAgeDays: number;
}

export const STATUS_CONFIGMAP = 'kubernanny-backup-check';

function isTarget(v: unknown): v is RestoreTarget {
  const t = v as Partial<RestoreTarget> | null;
  return (
    typeof t === 'object' &&
    t !== null &&
    typeof t.namespace === 'string' &&
    typeof t.cluster === 'string' &&
    typeof t.objectStore === 'string' &&
    (t.freshness === undefined || (typeof t.freshness?.database === 'string' && typeof t.freshness?.sql === 'string'))
  );
}

export function parseTargets(raw: string | undefined): RestoreTarget[] {
  if (!raw?.trim()) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('BACKUP_CHECK_TARGETS is not valid JSON');
  }
  if (!Array.isArray(parsed) || !parsed.every(isTarget)) {
    throw new Error(
      'BACKUP_CHECK_TARGETS must be a JSON list of { namespace, cluster, objectStore, serverName?, storageSize?, freshness?: { database, sql } }',
    );
  }
  return parsed;
}

export function loadBackupCheckConfig(env: NodeJS.ProcessEnv = process.env): BackupCheckConfig {
  const enabled = parseSwitch('BACKUP_CHECK', env.BACKUP_CHECK, false);
  const sandbox = env.BACKUP_CHECK_NAMESPACE || 'kubernanny-restore-test';
  const targets = enabled ? parseTargets(env.BACKUP_CHECK_TARGETS) : [];
  if (enabled && targets.some((t) => t.namespace === sandbox)) {
    throw new Error(`BACKUP_CHECK_TARGETS names a cluster in the sandbox namespace ${sandbox}`);
  }
  return {
    enabled,
    sandbox,
    targets,
    intervalHours: int('BACKUP_CHECK_INTERVAL_HOURS', env.BACKUP_CHECK_INTERVAL_HOURS, 168, 1, 24 * 90),
    timeoutMinutes: int('BACKUP_CHECK_TIMEOUT_MINUTES', env.BACKUP_CHECK_TIMEOUT_MINUTES, 60, 5, 24 * 60),
    maxAgeDays: int('BACKUP_CHECK_MAX_AGE_DAYS', env.BACKUP_CHECK_MAX_AGE_DAYS, 8, 1, 365),
  };
}

/** The last result per target and the last success, as kept in the status ConfigMap. */
export interface BackupCheckStatus {
  v: 1;
  targets: Record<string, { last: RestoreCheckResult; lastSuccess?: RestoreCheckResult }>;
}

export function mergeStatus(prev: BackupCheckStatus | null, result: RestoreCheckResult): BackupCheckStatus {
  const next: BackupCheckStatus = { v: 1, targets: { ...(prev?.targets ?? {}) } };
  const before = next.targets[result.target];
  next.targets[result.target] = {
    last: result,
    ...(result.ok ? { lastSuccess: result } : before?.lastSuccess ? { lastSuccess: before.lastSuccess } : {}),
  };
  return next;
}

/**
 * Runs the restore checks on a schedule, one target after the other, only on
 * the pod in charge. The result goes to the ConfigMap `kubernanny-backup-check`
 * in the sandbox namespace (key `status`) and to the log.
 */
export class BackupCheckService {
  private readonly logger = new Logger('BackupCheck');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly kube: KubeClient,
    private readonly config: BackupCheckConfig,
    private readonly isLeader: () => boolean,
  ) {}

  start(firstRunDelayMs = 10 * 60_000): void {
    if (!this.config.enabled || this.config.targets.length === 0) {
      return;
    }
    this.logger.log(
      `restore check on for ${this.config.targets.length} cluster(s), every ${this.config.intervalHours} h, sandbox ${this.config.sandbox}`,
    );
    const tick = () => {
      void this.runAll().finally(() => {
        this.timer = setTimeout(tick, this.config.intervalHours * 3_600_000);
        this.timer.unref();
      });
    };
    this.timer = setTimeout(tick, firstRunDelayMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
  }

  /** Every target once. Skipped while another round runs or this pod is not in charge. */
  async runAll(): Promise<RestoreCheckResult[]> {
    if (this.running || !this.isLeader()) {
      return [];
    }
    this.running = true;
    const results: RestoreCheckResult[] = [];
    try {
      // Leftovers of a run that was killed (pod restart, OOM) go first.
      await sweep(this.kube, this.config.sandbox);
      for (const target of this.config.targets) {
        const result = await runRestoreCheck(this.kube, target, {
          sandbox: this.config.sandbox,
          timeoutMs: this.config.timeoutMinutes * 60_000,
          log: (line) => this.logger.log(line),
        });
        this.logger[result.ok ? 'log' : 'warn'](
          `${result.target}: ${result.ok ? 'restored and verified' : `FAILED at ${result.stage}: ${result.error}`} in ${result.durationSeconds} s`,
        );
        results.push(result);
        await this.store(result).catch((e: unknown) =>
          this.logger.warn(`could not store the result: ${e instanceof Error ? e.message : String(e)}`),
        );
      }
    } catch (e) {
      this.logger.error(`restore check round failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.running = false;
    }
    return results;
  }

  private async store(result: RestoreCheckResult): Promise<void> {
    const path = `/api/v1/namespaces/${encodeURIComponent(this.config.sandbox)}/configmaps`;
    let prev: BackupCheckStatus | null = null;
    let exists = true;
    try {
      const cm = await this.kube.get<{ data?: { status?: string } }>(`${path}/${STATUS_CONFIGMAP}`);
      prev = cm.data?.status ? (JSON.parse(cm.data.status) as BackupCheckStatus) : null;
    } catch (e) {
      if (!(e instanceof KubeError && e.status === 404)) {
        throw e;
      }
      exists = false;
    }
    const data = { status: JSON.stringify(mergeStatus(prev?.v === 1 ? prev : null, result)) };
    if (exists) {
      await this.kube.mergePatch(`${path}/${STATUS_CONFIGMAP}`, { data });
    } else {
      await this.kube.create(path, { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: STATUS_CONFIGMAP }, data });
    }
  }
}
