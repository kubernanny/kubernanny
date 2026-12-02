import type { RestoreCheckResult, RestoreTarget } from './plan';

export type CheckKind = 'catalog' | 'restore';

/** Defaults when a target does not say: the catalog daily, the restore weekly. */
export const DEFAULT_INTERVAL_HOURS: Record<CheckKind, number> = { catalog: 24, restore: 168 };

/** The last result and the last success per target and kind, as kept in the status ConfigMap. */
export interface BackupCheckStatus {
  v: 1;
  targets: Record<string, Partial<Record<CheckKind, { last: RestoreCheckResult; lastSuccess?: RestoreCheckResult }>>>;
}

export function mergeStatus(prev: BackupCheckStatus | null, result: RestoreCheckResult): BackupCheckStatus {
  const next: BackupCheckStatus = { v: 1, targets: { ...(prev?.targets ?? {}) } };
  const perTarget = { ...(next.targets[result.target] ?? {}) };
  const before = perTarget[result.kind];
  perTarget[result.kind] = {
    last: result,
    ...(result.ok ? { lastSuccess: result } : before?.lastSuccess ? { lastSuccess: before.lastSuccess } : {}),
  };
  next.targets[result.target] = perTarget;
  return next;
}

export function targetKey(t: RestoreTarget): string {
  return `${t.namespace}/${t.cluster}`;
}

/** The interval of one kind for a target, or null when that kind is switched off for it. */
export function intervalHours(target: RestoreTarget, kind: CheckKind): number | null {
  const setting = kind === 'catalog' ? target.catalog : target.restore;
  if (setting === false) {
    return null;
  }
  return setting?.intervalHours ?? DEFAULT_INTERVAL_HOURS[kind];
}

/** "HH:MM-HH:MM", may wrap midnight ("22:00-04:00"); null when unreadable. */
export function parseWindow(window: string): { from: number; to: number } | null {
  const m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(window.trim());
  if (!m) {
    return null;
  }
  const [h1, m1, h2, m2] = m.slice(1).map(Number);
  if (h1 > 23 || h2 > 24 || m1 > 59 || m2 > 59) {
    return null;
  }
  return { from: h1 * 60 + m1, to: h2 * 60 + m2 };
}

/** Minutes since midnight of `now` in the time zone (the agent's TIMEZONE, else UTC). */
export function minuteOfDay(now: Date, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone || 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

export function inWindow(window: string | undefined, now: Date, timeZone?: string): boolean {
  if (!window) {
    return true;
  }
  const w = parseWindow(window);
  if (!w) {
    return false;
  }
  const t = minuteOfDay(now, timeZone);
  return w.from <= w.to ? t >= w.from && t < w.to : t >= w.from || t < w.to;
}

/**
 * Which checks are due now, catalog before restore and in the order of the
 * targets. A check is due when its kind is on for the target, the window is
 * open, and its last run (successful or not) is older than its interval. A
 * failed check is not retried sooner: a restore that fails tonight would fail
 * again in an hour and only cost the cluster twice.
 */
export function dueChecks(
  targets: RestoreTarget[],
  status: BackupCheckStatus | null,
  now: Date,
  timeZone?: string,
): { target: RestoreTarget; kind: CheckKind }[] {
  const due: { target: RestoreTarget; kind: CheckKind }[] = [];
  for (const kind of ['catalog', 'restore'] as const) {
    for (const target of targets) {
      const hours = intervalHours(target, kind);
      if (hours === null || !inWindow(target.window, now, timeZone)) {
        continue;
      }
      const last = status?.targets[targetKey(target)]?.[kind]?.last;
      const lastAt = Date.parse(last?.startedAt ?? '');
      if (!Number.isFinite(lastAt) || now.getTime() - lastAt >= hours * 3_600_000) {
        due.push({ target, kind });
      }
    }
  }
  return due;
}
