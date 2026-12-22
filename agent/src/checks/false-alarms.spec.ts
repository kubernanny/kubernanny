/** Readings that stayed silent on a real outage, or raised an alarm over nothing. */
import { describe, expect, it } from 'vitest';

import { allWorkloads } from '../discovery/discovery';
import { emptyInventory, Inventory, Workload } from '../inventory/inventory';
import { KubeClient, KubeError } from '../kube/kube-client';
import { WorkloadsCheck } from '../modules/core/workloads';
import { ExternalSecretsIntegration } from '../modules/integrations/external-secrets';
import { veleroLimits } from '../modules/integrations/velero';
import { ModuleContext } from '../modules/types';
import { de } from '../testing/i18n';
import { backupLimitHours, scheduleGapDays } from './backup-schedule';
import { evaluateCertificates } from './certificates.check';
import { CnpgCluster, evaluateCnpg, withBackupLimits } from './cnpg.check';
import { evaluateHpas, evaluatePdbs } from './maintenance.check';
import { evaluatePods, Pod } from './pods.check';

const NOW = new Date('2026-12-02T08:00:00Z');
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const ago = (minutes: number) => iso(NOW.getTime() - minutes * MIN);

describe('crash loops', () => {
  /** The pod at `at` when every run of its container lasts `runMs` and the kubelet backs off 10 s, 20 s, … up to 5 min. */
  function podAt(at: number, runMs: number): Pod {
    let start = 0;
    let crashes = 0;
    let last: { startedAt: string; finishedAt: string } | undefined;
    for (;;) {
      const end = start + runMs;
      const next = end + Math.min(300_000, 10_000 * 2 ** crashes);
      const pod = (state: object): Pod => ({
        metadata: { name: 'web-0', namespace: 'a', ownerReferences: [{ kind: 'StatefulSet', name: 'web' }] },
        status: {
          phase: 'Running',
          containerStatuses: [
            {
              name: 'web',
              ready: false,
              restartCount: crashes,
              state,
              ...(last ? { lastState: { terminated: { reason: 'Error', exitCode: 1, ...last } } } : {}),
            },
          ],
        },
      });
      if (at < end) {
        return pod({ running: { startedAt: iso(start) } });
      }
      crashes++;
      last = { startedAt: iso(start), finishedAt: iso(end) };
      if (at < next) {
        return pod({ waiting: { reason: 'CrashLoopBackOff' } });
      }
      start = next;
    }
  }

  it.each([2, 20, 60, 120, 300])('stays one issue between two crashes (runs of %i s)', (seconds) => {
    for (let at = 60 * MIN; at < 6 * 60 * MIN; at += 15_000) {
      const issues = evaluatePods([podAt(at, seconds * 1000)], new Date(at));
      expect(issues.map((i) => [i.id, i.severity])).toEqual([['pods/a/StatefulSet/web', 'critical']]);
    }
  });

  const running = (restartCount: number, minutes: number, lastRunMinutes: number): Pod => ({
    metadata: { name: 'x', namespace: 'a' },
    status: {
      phase: 'Running',
      containerStatuses: [
        {
          name: 'x',
          ready: true,
          restartCount,
          state: { running: { startedAt: ago(minutes) } },
          lastState: {
            terminated: {
              reason: 'Error',
              exitCode: 1,
              startedAt: ago(minutes + 1 + lastRunMinutes),
              finishedAt: ago(minutes + 1),
            },
          },
        },
      ],
    },
  });

  it('ends once the container runs clearly longer than before, and one restart is none', () => {
    expect(evaluatePods([running(5, 1, 0.5)], NOW)).toHaveLength(1);
    expect(evaluatePods([running(5, 2, 0.5)], NOW)).toEqual([]);
    expect(evaluatePods([running(1, 0.5, 0.5)], NOW)).toEqual([]);
    // Restarted again after weeks of running: not a loop.
    expect(evaluatePods([running(50, 0.5, 30_000)], NOW)).toEqual([]);
  });
});

describe('workloads', () => {
  const workload = (ready: number, replicas = 1): Workload => ({
    metadata: { name: 'web', namespace: 'a', creationTimestamp: ago(60 * 24) },
    spec: { replicas },
    status: { readyReplicas: ready },
  });
  const pod = (over: Partial<Pod['metadata']>, status: Pod['status']): Pod => ({
    metadata: { name: 'web-0', namespace: 'a', ownerReferences: [{ kind: 'StatefulSet', name: 'web' }], ...over },
    status,
  });
  const check = async (w: Workload, pods: Pod[]) => {
    const inv: Inventory = { ...emptyInventory(NOW), statefulsets: [w], pods: pods as Inventory['pods'] };
    expect(allWorkloads(inv)).toHaveLength(1);
    const result = await new WorkloadsCheck().run({ inv, now: NOW } as ModuleContext, () => true);
    return de(result.issues).map((i) => [i.id, i.severity, i.cause]);
  };

  it('an outage by a pod nobody can place stays critical under one id, and says why', async () => {
    const unschedulable = (minutes: number) =>
      pod(
        { creationTimestamp: ago(minutes) },
        {
          phase: 'Pending',
          conditions: [{ type: 'PodScheduled', status: 'False', message: '0/3 nodes are available' }],
        },
      );
    expect(await check(workload(0), [unschedulable(9)])).toEqual([
      ['workloads/a/StatefulSet/web', 'critical', expect.any(String)],
    ]);
    expect(await check(workload(0), [unschedulable(11)])).toEqual([
      ['workloads/a/StatefulSet/web', 'critical', expect.stringContaining('0/3 nodes are available')],
    ]);
  });

  it('gives new pods of an old workload five minutes, but reports a workload without pods at once', async () => {
    const starting = (minutes: number) => pod({ creationTimestamp: ago(minutes) }, { phase: 'Running' });
    expect(await check(workload(0), [starting(2)])).toEqual([]);
    expect(await check(workload(0), [starting(6)])).toHaveLength(1);
    expect(await check(workload(0), [])).toHaveLength(1);
    // One pod restarts, another one has been unready for an hour.
    expect(await check(workload(0, 2), [starting(2), starting(60)])).toHaveLength(1);
  });
});

describe('certificates', () => {
  const cert = (daysLeft: number, renewsInDays?: number) => ({
    metadata: { name: 'c', namespace: 'a' },
    status: {
      notAfter: iso(NOW.getTime() + daysLeft * 1440 * MIN),
      ...(renewsInDays !== undefined ? { renewalTime: iso(NOW.getTime() + renewsInDays * 1440 * MIN) } : {}),
    },
  });
  const severity = (c: ReturnType<typeof cert>) =>
    evaluateCertificates([c], NOW, { warnDays: 14, criticalDays: 3 }).map((i) => i.severity);

  it('judges the days left only once the renewal is overdue', () => {
    expect(severity(cert(5, 3))).toEqual([]);
    expect(severity(cert(0.9, 0.6))).toEqual([]);
    expect(severity(cert(10, -5))).toEqual(['warning']);
    expect(severity(cert(2, -28))).toEqual(['critical']);
    expect(severity(cert(10))).toEqual(['warning']);
  });
});

describe('backup schedules', () => {
  it.each([
    ['0 2 * * *', 1],
    ['0 */6 * * *', 1],
    ['0 0 2 * * *', 1],
    ['0 3 * * 0', 7],
    ['0 3 * * 7', 7],
    ['0 0 3 * * sun', 7],
    ['0 3 * * 1-5', 3],
    ['0 3 */2 * *', 2],
    ['0 3 1 * *', 31],
    ['CRON_TZ=Europe/Berlin 0 3 * * MON,THU', 4],
    ['0 3 1 * 0', 7],
    ['0 3 1 jan *', 365],
    ['@weekly', 7],
    ['@every 168h', 7],
    ['@every 12h', 1],
    ['whenever', null],
    ['0 3 45 * *', null],
  ])('%s leaves at most %s days between two runs', (expr, days) => {
    expect(scheduleGapDays(expr, NOW)).toBe(days);
  });

  it('gives a rarer schedule its interval plus the same slack', () => {
    expect(backupLimitHours(['0 2 * * *'], 26, NOW)).toBe(26);
    expect(backupLimitHours(['0 3 * * 0'], 26, NOW)).toBe(170);
    expect(backupLimitHours(['0 3 * * 0', '0 2 * * *'], 26, NOW)).toBe(26);
    expect(backupLimitHours([], 26, NOW)).toBe(26);
    expect(backupLimitHours(['whenever'], 26, NOW)).toBe(26);
  });

  it('a weekly database backup is late after a week, not after a day', () => {
    const cluster = (hours: number, annotations?: Record<string, string>): CnpgCluster => ({
      metadata: { name: 'db', namespace: 'a', annotations },
      spec: { instances: 1, backup: {} },
      status: {
        phase: 'Cluster in healthy state',
        readyInstances: annotations ? 0 : 1,
        lastSuccessfulBackup: ago(hours * 60),
      },
    });
    const weekly = {
      metadata: { name: 's', namespace: 'a' },
      spec: { schedule: '0 0 3 * * 0', cluster: { name: 'db' } },
    };
    const ids = (c: CnpgCluster, scheduled = [weekly]) =>
      evaluateCnpg(withBackupLimits([c], scheduled, 26, NOW), NOW, { backupMaxAgeHours: 26 }).map((i) => i.id);
    expect(ids(cluster(100))).toEqual([]);
    expect(ids(cluster(171))).toEqual(['cnpg/a/db/backup']);
    expect(ids(cluster(100), [])).toEqual(['cnpg/a/db/backup']);
    expect(ids(cluster(100), [{ ...weekly, spec: { ...weekly.spec, suspend: true } } as typeof weekly])).toEqual([
      'cnpg/a/db/backup',
    ]);
    // Shut down on purpose.
    expect(ids(cluster(999, { 'cnpg.io/hibernation': 'on' }))).toEqual([]);
  });

  it('does not judge a deleted Velero schedule, and keeps the limit when schedules cannot be read', () => {
    const limit = veleroLimits([{ metadata: { name: 'full' }, spec: { schedule: '0 3 * * 0' } }], 26, NOW);
    expect(limit('full')).toBe(170);
    expect(limit('deleted')).toBe(Infinity);
    expect(veleroLimits(null, 26, NOW)('full')).toBe(26);
  });
});

describe('autoscalers and disruption budgets', () => {
  it('a target scaled to zero is no missing metric', () => {
    const hpa = (reason: string) => ({
      metadata: { name: 'h', namespace: 'a' },
      status: { conditions: [{ type: 'ScalingActive', status: 'False', reason, lastTransitionTime: ago(60) }] },
    });
    expect(evaluateHpas([hpa('ScalingDisabled')], NOW)).toEqual([]);
    expect(evaluateHpas([hpa('FailedGetResourceMetric')], NOW)).toHaveLength(1);
  });

  it('a budget is only to blame while all its pods are healthy', () => {
    const pdb = (currentHealthy: number, desiredHealthy: number, expectedPods: number) => ({
      metadata: { name: 'p', namespace: 'a' },
      spec: { minAvailable: desiredHealthy },
      status: { currentHealthy, desiredHealthy, expectedPods, disruptionsAllowed: 0 },
    });
    expect(evaluatePdbs([pdb(1, 1, 2)])).toEqual([]);
    expect(evaluatePdbs([pdb(1, 1, 1)])).toHaveLength(1);
  });
});

describe('operators that cannot be read', () => {
  class Answers extends KubeClient {
    constructor(private readonly answer: (path: string) => unknown[] | null) {
      super();
    }
    override get inCluster(): boolean {
      return false;
    }
    override async list<T>(path: string): Promise<T[] | null> {
      return this.answer(path) as T[] | null;
    }
  }
  const run = (answer: (path: string) => unknown[] | null) =>
    new ExternalSecretsIntegration().run(
      { kube: new Answers(answer), now: NOW, inv: emptyInventory(NOW) } as unknown as ModuleContext,
      {} as never,
      () => true,
    );
  const broken = {
    metadata: { name: 's', namespace: 'a' },
    status: { conditions: [{ type: 'Ready', status: 'False', message: 'no' }] },
  };

  it('are not called ready', async () => {
    await expect(
      run(() => {
        throw new KubeError(503, 'unavailable');
      }),
    ).rejects.toThrow('unavailable');
    expect((await run(() => null)).error).toBeDefined();
    const partly = await run((path) => {
      if (path.endsWith('/externalsecrets')) {
        return [broken];
      }
      throw new KubeError(403, 'forbidden');
    });
    expect(partly.issues).toHaveLength(1);
    expect(de({ e: partly.error }).e).toContain('ClusterSecretStore');
    // Only one of the kinds installed is fine.
    expect((await run((path) => (path.endsWith('/externalsecrets') ? [] : null))).error).toBeUndefined();
  });
});
