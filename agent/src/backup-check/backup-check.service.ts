import { int, parseSwitch } from '../config';
import type { KubeClient } from '../kube/kube-client';
import { KubeError } from '../kube/kube-client';
import { Logger } from '../logger';
import { backupCheckState } from './backup-check.check';
import { RestoreCheckResult, RestoreTarget } from './plan';
import { runCatalogCheck, runRestoreCheck, sweep } from './runner';
import { BackupCheckStatus, dueChecks, mergeStatus, parseWindow, targetKey } from './schedule';

export { mergeStatus } from './schedule';

/**
 * Restore check settings (prototype). Off unless BACKUP_CHECK=on; the Helm
 * chart sets these from `backupCheck.*` and creates the sandbox namespace
 * with a Role that reaches nothing else.
 */
export interface BackupCheckConfig {
  enabled: boolean;
  sandbox: string;
  targets: RestoreTarget[];
  /** Default time limit of a restore; a target's `restore.timeoutMinutes` overrides it. */
  timeoutMinutes: number;
  /** The catalog check fails when the newest backup is older (BACKUP_MAX_AGE_HOURS, like the CNPG module). */
  maxBackupAgeHours: number;
  /** barman-cloud for ObjectStore (plugin) sources: the plugin's sidecar image. */
  barmanImage: string;
  /** Time zone of the targets' windows: the agent's TZ. */
  timeZone?: string;
  /** A hint per target after a successful restore (BACKUP_CHECK_SUCCESS_HINT). */
  successHint: boolean;
}

export const STATUS_CONFIGMAP = 'kubernanny-backup-check';
/** How often the schedule looks for due checks. */
export const TICK_MS = 15 * 60_000;
const DEFAULT_BARMAN_IMAGE = 'ghcr.io/cloudnative-pg/plugin-barman-cloud-sidecar:v0.16.0';

function isHours(v: unknown): boolean {
  return v === undefined || (typeof v === 'number' && v >= 1 && v <= 24 * 90);
}

/** Why a target from BACKUP_CHECK_TARGETS is not usable, or null. */
export function targetProblem(v: unknown): string | null {
  const t = v as Partial<RestoreTarget> | null;
  if (typeof t !== 'object' || t === null || typeof t.namespace !== 'string' || typeof t.cluster !== 'string') {
    return 'needs namespace and cluster';
  }
  const name = `${t.namespace}/${t.cluster}`;
  if (t.objectStore !== undefined && typeof t.objectStore !== 'string') {
    return `${name}: objectStore must be a name`;
  }
  if (t.credentialsSecret !== undefined && typeof t.credentialsSecret !== 'string') {
    return `${name}: credentialsSecret must be a name`;
  }
  if (
    t.freshness !== undefined &&
    (typeof t.freshness?.database !== 'string' || typeof t.freshness?.sql !== 'string')
  ) {
    return `${name}: freshness needs database and sql`;
  }
  if (t.catalog !== undefined && t.catalog !== false && !isHours(t.catalog.intervalHours)) {
    return `${name}: catalog.intervalHours must be 1 to 2160`;
  }
  if (t.restore !== undefined && t.restore !== false) {
    const r = t.restore;
    if (!isHours(r.intervalHours)) {
      return `${name}: restore.intervalHours must be 1 to 2160`;
    }
    if (r.recoverTo !== undefined && r.recoverTo !== 'latest' && r.recoverTo !== 'backup-end') {
      return `${name}: restore.recoverTo must be latest or backup-end`;
    }
    if (r.maxSizeGi !== undefined && !(typeof r.maxSizeGi === 'number' && r.maxSizeGi > 0)) {
      return `${name}: restore.maxSizeGi must be a positive number`;
    }
  }
  if (t.image !== undefined && typeof t.image !== 'string') {
    return `${name}: image must be an image reference`;
  }
  if (
    t.imagePullSecrets !== undefined &&
    !(Array.isArray(t.imagePullSecrets) && t.imagePullSecrets.every((n) => typeof n === 'string'))
  ) {
    return `${name}: imagePullSecrets must be a list of Secret names`;
  }
  if (t.window !== undefined && (typeof t.window !== 'string' || !parseWindow(t.window))) {
    return `${name}: window must look like "01:00-05:00"`;
  }
  return null;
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
  if (!Array.isArray(parsed)) {
    throw new Error('BACKUP_CHECK_TARGETS must be a JSON list of targets');
  }
  for (const t of parsed) {
    const problem = targetProblem(t);
    if (problem) {
      throw new Error(`BACKUP_CHECK_TARGETS: ${problem}`);
    }
  }
  return parsed as RestoreTarget[];
}

export function loadBackupCheckConfig(env: NodeJS.ProcessEnv = process.env): BackupCheckConfig {
  const enabled = parseSwitch('BACKUP_CHECK', env.BACKUP_CHECK, false);
  const sandbox = env.BACKUP_CHECK_NAMESPACE || 'kubernanny-restore-test';
  const targets = enabled ? parseTargets(env.BACKUP_CHECK_TARGETS) : [];
  if (targets.some((t) => t.namespace === sandbox)) {
    throw new Error(`BACKUP_CHECK_TARGETS names a cluster in the sandbox namespace ${sandbox}`);
  }
  return {
    enabled,
    sandbox,
    targets,
    timeoutMinutes: int('BACKUP_CHECK_TIMEOUT_MINUTES', env.BACKUP_CHECK_TIMEOUT_MINUTES, 60, 5, 24 * 60),
    maxBackupAgeHours: int('BACKUP_MAX_AGE_HOURS', env.BACKUP_MAX_AGE_HOURS, 26, 1, 24 * 365),
    barmanImage: env.BACKUP_CHECK_BARMAN_IMAGE || DEFAULT_BARMAN_IMAGE,
    timeZone: env.TZ || undefined,
    successHint: parseSwitch('BACKUP_CHECK_SUCCESS_HINT', env.BACKUP_CHECK_SUCCESS_HINT, false),
  };
}

/**
 * Runs the due checks every TICK_MS, one at a time, only on the pod in
 * charge. Results go to the ConfigMap `kubernanny-backup-check` in the
 * sandbox (key `status`), which is also what decides when a check is due
 * again, so a restart of the agent does not start every check anew.
 */
export class BackupCheckService {
  private readonly logger = new Logger('BackupCheck');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private swept = false;

  constructor(
    private readonly kube: KubeClient,
    private readonly config: BackupCheckConfig,
    private readonly isLeader: () => boolean,
    /** The module's switch in the app: off pauses the checks. */
    private readonly moduleOn: () => boolean = () => true,
    private readonly now: () => Date = () => new Date(),
  ) {
    backupCheckState.view = { targets: config.targets, status: null, successHint: config.successHint };
  }

  start(firstTickMs = 5 * 60_000): void {
    if (!this.config.enabled || this.config.targets.length === 0) {
      return;
    }
    this.logger.log(`backup check on for ${this.config.targets.length} cluster(s), sandbox ${this.config.sandbox}`);
    const tick = () => {
      void this.tick().finally(() => {
        this.timer = setTimeout(tick, TICK_MS);
        this.timer.unref();
      });
    };
    this.timer = setTimeout(tick, firstTickMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
  }

  /** Runs whatever is due. Skipped while a check runs or this pod is not in charge. */
  async tick(): Promise<RestoreCheckResult[]> {
    if (this.running || !this.isLeader()) {
      return [];
    }
    if (!this.moduleOn()) {
      // Still show the last results, but start nothing.
      this.publish(await this.readStatus().catch(() => null));
      return [];
    }
    this.running = true;
    const results: RestoreCheckResult[] = [];
    try {
      if (!this.swept) {
        // Leftovers of a check that was killed with the agent (restart, OOM) go first.
        await sweep(this.kube, this.config.sandbox);
        this.swept = true;
      }
      let status = await this.readStatus();
      this.publish(status);
      for (const { target, kind } of dueChecks(this.config.targets, status, this.now(), this.config.timeZone)) {
        if (!this.isLeader()) {
          break;
        }
        const result =
          kind === 'catalog'
            ? await runCatalogCheck(this.kube, target, {
                sandbox: this.config.sandbox,
                timeoutMs: 5 * 60_000,
                barmanImage: this.config.barmanImage,
                maxAgeHours: this.config.maxBackupAgeHours,
                log: (line) => this.logger.log(line),
              })
            : await runRestoreCheck(this.kube, target, {
                sandbox: this.config.sandbox,
                timeoutMs: ((target.restore || {}).timeoutMinutes ?? this.config.timeoutMinutes) * 60_000,
                backupId: status?.targets[targetKey(target)]?.catalog?.lastSuccess?.newestBackup?.id,
                log: (line) => this.logger.log(line),
              });
        this.logger[result.ok || result.stage === 'skipped' ? 'log' : 'warn'](
          `${result.target} ${kind}: ${result.ok ? 'ok' : `${result.stage}: ${result.error}`} (${result.durationSeconds} s)`,
        );
        results.push(result);
        status = mergeStatus(status, result);
        this.publish(status);
        await this.writeStatus(status).catch((e: unknown) =>
          this.logger.warn(`could not store the result: ${e instanceof Error ? e.message : String(e)}`),
        );
      }
    } catch (e) {
      this.logger.error(`backup check failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.running = false;
    }
    return results;
  }

  /** Hands the results to the module (backup-check.check.ts), which turns them into issues on its next run. */
  private publish(status: BackupCheckStatus | null): void {
    backupCheckState.view = { targets: this.config.targets, status, successHint: this.config.successHint };
  }

  private path(): string {
    return `/api/v1/namespaces/${encodeURIComponent(this.config.sandbox)}/configmaps`;
  }

  private async readStatus(): Promise<BackupCheckStatus | null> {
    try {
      const cm = await this.kube.get<{ data?: { status?: string } }>(`${this.path()}/${STATUS_CONFIGMAP}`);
      const parsed = cm.data?.status ? (JSON.parse(cm.data.status) as BackupCheckStatus) : null;
      return parsed?.v === 1 ? parsed : null;
    } catch (e) {
      if (e instanceof KubeError && e.status === 404) {
        return null;
      }
      if (e instanceof SyntaxError) {
        this.logger.warn('the stored status is not readable, starting over');
        return null;
      }
      throw e;
    }
  }

  private async writeStatus(status: BackupCheckStatus): Promise<void> {
    const data = { status: JSON.stringify(status) };
    try {
      await this.kube.mergePatch(`${this.path()}/${STATUS_CONFIGMAP}`, { data });
    } catch (e) {
      if (!(e instanceof KubeError && e.status === 404)) {
        throw e;
      }
      await this.kube.create(this.path(), {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        metadata: { name: STATUS_CONFIGMAP },
        data,
      });
    }
  }
}
