/**
 * Failures a real cluster (kind, Kubernetes 1.37) hid from the agent when it
 * was broken on purpose: each stayed without an issue, or was reported
 * without the reason Kubernetes knew.
 */
import { describe, expect, it } from 'vitest';

import { emptyInventory, Inventory, Job, KubeEvent, Service, Workload } from '../inventory/inventory';
import { RoutesCheck } from '../modules/core/routes';
import { evaluateClusterDns, evaluateWorkloads } from '../modules/core/workloads';
import { ModuleContext } from '../modules/types';
import { en } from '../testing/i18n';
import { scheduleGapMs } from './backup-schedule';
import {
  ControlPlaneLease,
  evaluateControlPlane,
  evaluateStaleApis,
  evaluateTerminatingNamespaces,
  namespaceWaitsFor,
} from './control-plane.check';
import { evaluateCronJobs } from './cron.check';
import { evaluatePods, evaluateRestarts, Pod } from './pods.check';
import { evaluateRoutes, evaluateServedCertificates, tlsHosts } from './routes.check';

const NOW = new Date('2026-12-25T15:00:00Z');
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * MIN).toISOString();
const inv = (over: Partial<Inventory>): Inventory => ({ ...emptyInventory(NOW), ...over });

describe('why a workload is not ready', () => {
  const web: Workload = {
    metadata: { name: 'web', namespace: 'a', creationTimestamp: ago(60) },
    spec: { replicas: 1 },
    status: { readyReplicas: 0 },
  };
  const event = (kind: string, name: string, reason: string, message: string, minutes = 1): KubeEvent => ({
    metadata: { name: `${name}.1`, namespace: 'a' },
    type: 'Warning',
    reason,
    message,
    lastTimestamp: ago(minutes),
    involvedObject: { kind, name, namespace: 'a' },
  });
  const pod = (status: Pod['status'], node?: string) =>
    ({
      metadata: {
        name: 'web-5c6f7d8b9-x',
        namespace: 'a',
        creationTimestamp: ago(30),
        labels: { 'pod-template-hash': '5c6f7d8b9' },
        ownerReferences: [{ kind: 'ReplicaSet', name: 'web-5c6f7d8b9' }],
      },
      spec: { nodeName: node },
      status,
    }) as Inventory['pods'][number];
  const cause = (over: Partial<Inventory>) =>
    en(evaluateWorkloads(inv({ deployments: [web], ...over }), new Set()))[0].cause;

  it('names what keeps the pods from being created', () => {
    const quota = 'Error creating: pods "web-5c6f7d8b9-" is forbidden: exceeded quota: q';
    expect(cause({ events: [event('ReplicaSet', 'web-5c6f7d8b9', 'FailedCreate', quota)] })).toContain(quota);
    // Another Deployment whose name begins the same, and an event from this morning.
    expect(cause({ events: [event('ReplicaSet', 'web-api-5c6f7d8b9', 'FailedCreate', quota)] })).toBe(
      'No replica is ready.',
    );
    expect(cause({ events: [event('ReplicaSet', 'web-5c6f7d8b9', 'FailedCreate', quota, 120)] })).toBe(
      'No replica is ready.',
    );
  });

  it('names what the pod waits for', () => {
    const waits = { phase: 'Pending' };
    expect(
      cause({ pods: [pod(waits)], events: [event('Pod', 'web-5c6f7d8b9-x', 'FailedMount', 'secret "s" not found')] }),
    ).toBe('web-5c6f7d8b9-x: secret "s" not found');
    expect(
      cause({ pods: [pod(waits)], events: [event('Pod', 'web-5c6f7d8b9-x', 'Unhealthy', 'Readiness probe failed: ')] }),
    ).toBe('web-5c6f7d8b9-x: Readiness probe failed');
    expect(
      cause({
        pods: [pod({ conditions: [{ type: 'PodScheduled', status: 'False', message: '0/2 nodes are available' }] })],
      }),
    ).toContain('0/2 nodes are available');
    expect(
      cause({
        pods: [
          pod({
            ...waits,
            initContainerStatuses: [
              { name: 'migrate', ready: false, restartCount: 0, state: { running: { startedAt: ago(20) } } },
            ],
          }),
        ],
      }),
    ).toContain('Init container migrate has been running for 20 min');
    expect(
      cause({
        pods: [pod({ phase: 'Running' }, 'n1')],
        nodes: [{ metadata: { name: 'n1' }, status: { conditions: [{ type: 'Ready', status: 'Unknown' }] } }],
      }),
    ).toContain('is on node n1, which is not ready');
  });
});

describe('CronJobs', () => {
  const cron = (spec: object, last?: number, created = 60 * 24 * 90): Inventory['cronjobs'][number] => ({
    metadata: { name: 'c', namespace: 'a', creationTimestamp: ago(created) },
    spec,
    status: last === undefined ? {} : { lastScheduleTime: ago(last) },
  });
  const run = (name: string, minutes: number, done = false): Job => ({
    metadata: {
      name,
      namespace: 'a',
      creationTimestamp: ago(minutes),
      ownerReferences: [{ kind: 'CronJob', name: 'c' }],
    },
    status: done ? { completionTime: ago(minutes - 1) } : {},
  });
  const titles = (c: Inventory['cronjobs'][number], jobs: Job[] = []) =>
    en(evaluateCronJobs(inv({ cronjobs: [c], jobs }))).map((i) => i.title);

  it.each([
    ['* * * * *', 1],
    ['*/5 * * * *', 5],
    ['0 * * * *', 60],
    ['@hourly', 60],
    ['0 8-17 * * *', 15 * 60],
    ['0 3 * * *', 1440],
    ['30 3 * * 1-5', 3 * 1440],
    ['@every 90m', 90],
    ['nonsense', null],
  ])('%s leaves %s minutes between two runs', (expr, minutes) => {
    expect(scheduleGapMs(expr, NOW)).toBe(minutes === null ? null : minutes * MIN);
  });

  it('reports a run that hangs and holds back the others', () => {
    const c = cron({ schedule: '*/5 * * * *', concurrencyPolicy: 'Forbid' }, 90);
    expect(titles(c, [run('c-1', 90)])).toEqual(['CronJob a/c: a run has been hanging for 2 h']);
    // A long run of a frequent CronJob, and one of a daily CronJob that takes half a day, are nothing.
    expect(titles(c, [run('c-1', 40)])).toEqual([]);
    expect(titles(cron({ schedule: '0 3 * * *', concurrencyPolicy: 'Forbid' }, 720), [run('c-1', 720)])).toEqual([]);
  });

  it('judges nothing while the Jobs could not be read', () => {
    const c = cron({ schedule: '*/5 * * * *', concurrencyPolicy: 'Forbid' }, 90);
    expect(evaluateCronJobs(inv({ cronjobs: [c] }))).toHaveLength(1);
    expect(evaluateCronJobs(inv({ cronjobs: [c], stale: ['jobs'] }))).toEqual([]);
  });

  it('leaves a run whose pod cannot start to the issue that says why', () => {
    const c = cron({ schedule: '*/5 * * * *', concurrencyPolicy: 'Forbid' }, 90);
    const pod: Pod = {
      metadata: { name: 'c-1-x', namespace: 'a', ownerReferences: [{ kind: 'Job', name: 'c-1' }] },
      status: {
        phase: 'Pending',
        containerStatuses: [
          { name: 'c', ready: false, restartCount: 0, state: { waiting: { reason: 'ErrImagePull' } } },
        ],
      },
    };
    const jobs = [run('c-1', 90)];
    expect(evaluateCronJobs(inv({ cronjobs: [c], jobs }), evaluatePods([pod], NOW, new Map(), jobs))).toEqual([]);
  });

  it('reports runs that pile up', () => {
    const c = cron({ schedule: '0 * * * *' }, 10);
    const runs = [run('c-3', 10), run('c-2', 70), run('c-1', 130)];
    expect(titles(c, runs)).toEqual(['CronJob a/c: 3 runs at the same time']);
    expect(titles(c, runs.slice(0, 2))).toEqual([]);
  });

  it('reports a CronJob nobody starts, whatever the time zone or the clock change', () => {
    const daily = { schedule: '0 3 * * *' };
    expect(titles(cron(daily, 25 * 60))).toEqual([]);
    expect(titles(cron(daily, 26 * 60))).toEqual(['CronJob a/c no longer starts']);
    expect(titles(cron({ schedule: '0 3 * * 1-5' }, 60 * 71))).toEqual([]);
    // Every eight hours in local time: nine in the night the clocks go back.
    const thrice = { schedule: '0 */8 * * *', timeZone: 'Europe/Berlin' };
    expect(titles(cron(thrice, 9 * 60))).toEqual([]);
    expect(titles(cron(thrice, 10 * 60))).toEqual(['CronJob a/c no longer starts']);
    // Every hour stays every hour.
    expect(titles(cron({ schedule: '0 * * * *' }, 80))).toEqual(['CronJob a/c no longer starts']);
    expect(titles(cron(daily, undefined, 60))).toEqual([]);
    expect(titles(cron(daily, undefined))).toEqual(['CronJob a/c no longer starts']);
    // On purpose, or a missed run that is dropped by its deadline (also after suspending ended).
    expect(titles(cron({ ...daily, suspend: true }, 9999))).toEqual([]);
    expect(titles(cron({ ...daily, startingDeadlineSeconds: 60 }, 9999))).toEqual([]);
  });

  it('keeps one issue while every run fails to start, as a warning', () => {
    const waiting = (job: string): Pod => ({
      metadata: { name: `${job}-x`, namespace: 'a', ownerReferences: [{ kind: 'Job', name: job }] },
      status: {
        phase: 'Pending',
        containerStatuses: [
          { name: 'c', ready: false, restartCount: 0, state: { waiting: { reason: 'ErrImagePull' } } },
        ],
      },
    });
    const issues = evaluatePods([waiting('c-1'), waiting('c-2'), waiting('solo')], NOW, new Map(), [
      run('c-1', 2),
      run('c-2', 1),
    ]);
    expect(issues.map((i) => [i.id, i.severity, i.actions.map((a) => a.type)])).toEqual([
      ['pods/a/CronJob/c', 'warning', ['logs']],
      ['pods/a/Job/solo', 'warning', ['logs']],
    ]);
  });
});

describe('containers that restart again and again', () => {
  const pod = (restartCount: number, ageHours: number, over: object = {}): Pod => ({
    metadata: { name: 'p', namespace: 'a', creationTimestamp: ago(ageHours * 60) },
    status: {
      phase: 'Running',
      containerStatuses: [
        {
          name: 'app',
          ready: true,
          restartCount,
          state: { running: { startedAt: ago(30) } },
          lastState: {
            terminated: { reason: 'OOMKilled', exitCode: 137, startedAt: ago(151), finishedAt: ago(31), ...over },
          },
        },
      ],
    },
  });
  const ids = (p: Pod) => evaluateRestarts([p], NOW).map((i) => i.id);

  it('reports them although no single run is short enough for a crash loop', () => {
    expect(evaluatePods([pod(6, 12)], NOW)).toEqual([]);
    expect(ids(pod(6, 12))).toEqual(['pods/a/Pod/p/restarts']);
  });

  it('leaves alone what restarted rarely, long ago, cleanly or with its node', () => {
    expect(ids(pod(2, 4))).toEqual([]);
    expect(ids(pod(6, 24 * 30))).toEqual([]);
    expect(ids(pod(6, 24, { finishedAt: ago(60 * 10) }))).toEqual([]);
    expect(ids(pod(6, 12, { exitCode: 0, reason: 'Completed' }))).toEqual([]);
    expect(ids(pod(6, 12, { exitCode: 255, reason: 'Unknown' }))).toEqual([]);
  });
});

describe('the control plane', () => {
  const lease = (name: ControlPlaneLease, minutes: number) => new Map([[name, NOW.getTime() - minutes * MIN]]);
  const ids = (m: Map<ControlPlaneLease, number>, pods: Inventory['pods'] = [], seen: ControlPlaneLease[] = []) =>
    evaluateControlPlane(inv({ pods }), m, new Set(seen)).map((i) => [i.id, i.severity]);

  it('reports a scheduler or controller manager that stopped renewing its lease', () => {
    expect(ids(lease('kube-scheduler', 4))).toEqual([]);
    expect(ids(lease('kube-scheduler', 6))).toEqual([['apiserver/kube-scheduler', 'critical']]);
    expect(ids(lease('kube-controller-manager', 6))).toEqual([['apiserver/kube-controller-manager', 'critical']]);
  });

  it('takes an old lease for a leftover, unless it was alive while the agent ran', () => {
    expect(ids(lease('kube-scheduler', 60 * 48))).toEqual([]);
    expect(ids(lease('kube-scheduler', 60 * 48), [], ['kube-scheduler'])).toHaveLength(1);
  });

  it('believes the pods: one placed or created since shows the component at work without a lease', () => {
    const pod = (kind: string) =>
      ({
        metadata: { name: 'p', namespace: 'a', creationTimestamp: ago(5), ownerReferences: [{ kind, name: 'x' }] },
        status: { conditions: [{ type: 'PodScheduled', status: 'True', lastTransitionTime: ago(5) }] },
      }) as Inventory['pods'][number];
    expect(ids(lease('kube-scheduler', 30), [pod('ReplicaSet')])).toEqual([]);
    expect(ids(lease('kube-controller-manager', 30), [pod('ReplicaSet')])).toEqual([]);
    // The kubelet runs static pods on its own.
    expect(ids(lease('kube-scheduler', 30), [pod('Node')])).toHaveLength(1);
  });

  it('reports an API without a backend after five minutes, and forgets it once it answers', () => {
    const since = new Map<string, number>();
    const at = (minutes: number, stale = true) =>
      evaluateStaleApis(
        stale
          ? [
              { group: 'custom.example.com', version: 'v1' },
              { group: 'metrics.k8s.io', version: 'v1beta1' },
            ]
          : [],
        since,
        new Date(NOW.getTime() + minutes * MIN),
      ).map((i) => i.id);
    expect(at(0)).toEqual([]);
    expect(at(5)).toEqual(['apiserver/api/v1.custom.example.com']);
    expect(at(6, false)).toEqual([]);
    expect(at(7)).toEqual([]);
  });

  it('says what a hanging namespace waits for', () => {
    const waitsFor = namespaceWaitsFor([
      { type: 'NamespaceDeletionContentFailure', status: 'False', message: 'All content successfully deleted' },
      { type: 'NamespaceContentRemaining', status: 'True', message: 'Some resources are remaining' },
      { type: 'NamespaceFinalizersRemaining', status: 'True', message: 'finalizers remaining: example.com/never' },
    ]);
    const ns = (minutes: number) =>
      en(
        evaluateTerminatingNamespaces(
          inv({ terminatingNamespaces: [{ name: 'old', since: NOW.getTime() - minutes * MIN, waitsFor }] }),
        ),
      );
    expect(ns(10)).toEqual([]);
    expect(ns(20)[0].cause).toContain('finalizers remaining: example.com/never.');
  });
});

describe('the cluster DNS', () => {
  const dns: Service = {
    metadata: { name: 'kube-dns', namespace: 'kube-system' },
    spec: { selector: { 'k8s-app': 'kube-dns' }, ports: [{ port: 53, protocol: 'UDP' }] },
  };
  const pod = {
    metadata: { name: 'coredns-1', namespace: 'kube-system', labels: { 'k8s-app': 'kube-dns' } },
  } as Inventory['pods'][number];

  it('is an outage without a pod, and nothing where no such Service exists', () => {
    expect(evaluateClusterDns(inv({ services: [dns] })).map((i) => [i.id, i.severity])).toEqual([
      ['workloads/dns', 'critical'],
    ]);
    expect(evaluateClusterDns(inv({ services: [dns], pods: [pod] }))).toEqual([]);
    expect(evaluateClusterDns(inv({}))).toEqual([]);
  });
});

describe('addresses', () => {
  const service = (name: string, spec: Service['spec']): Service => ({ metadata: { name, namespace: 'a' }, spec });
  const ingress = (svc: string, port: { number?: number; name?: string } = { number: 80 }, minutes = 60) => ({
    metadata: { name: 'web', namespace: 'a', creationTimestamp: ago(minutes) },
    status: { loadBalancer: { ingress: [{ ip: '192.0.2.7' }] } },
    spec: {
      tls: [{ hosts: ['shop.example.com'], secretName: 'shop-tls' }],
      rules: [{ host: 'shop.example.com', http: { paths: [{ backend: { service: { name: svc, port } } }] } }],
    },
  });
  const web = service('web', { selector: { app: 'web' }, ports: [{ name: 'http', port: 80 }] });
  const deployment: Workload = {
    metadata: { name: 'web', namespace: 'a' },
    spec: { replicas: 0, template: { metadata: { labels: { app: 'web' } } } },
  };
  const causes = (over: Partial<Inventory>) => en(evaluateRoutes(inv(over))).map((i) => i.cause);

  it('lead nowhere without the Service, its port or anything it selects', () => {
    expect(causes({ ingresses: [ingress('gone')] })).toEqual([expect.stringContaining('does not exist')]);
    expect(causes({ ingresses: [ingress('web', { number: 81 })], services: [web], deployments: [deployment] })).toEqual(
      [expect.stringContaining('has no port 81 (it has: 80)')],
    );
    expect(causes({ ingresses: [ingress('web')], services: [web] })).toEqual([expect.stringContaining('app=web')]);
  });

  it('are fine when scaled to 0 on purpose, when new, or behind a Service without selector', () => {
    expect(
      causes({ ingresses: [ingress('web', { name: 'http' })], services: [web], deployments: [deployment] }),
    ).toEqual([]);
    expect(causes({ ingresses: [ingress('gone', undefined, 5)] })).toEqual([]);
    expect(causes({ ingresses: [ingress('ext')], services: [service('ext', { ports: [{ port: 80 }] })] })).toEqual([]);
    expect(
      causes({ ingresses: [ingress('ext', { number: 443 })], services: [service('ext', { type: 'ExternalName' })] }),
    ).toEqual([]);
    const dashboard = {
      metadata: { name: 'd', namespace: 'a', creationTimestamp: ago(60) },
      spec: { routes: [{ services: [{ name: 'api@internal', kind: 'TraefikService' }, { name: 'api@internal' }] }] },
    };
    expect(causes({ ingressRoutes: [dashboard] })).toEqual([]);
  });

  it('are not judged while the Services or workloads could not be read', () => {
    expect(causes({ ingresses: [ingress('gone')], stale: ['services'] })).toEqual([]);
    expect(causes({ ingresses: [ingress('web')], services: [web], stale: ['deployments'] })).toEqual([]);
    // One failed read later: the last list is kept, and the open issue with it.
    expect(causes({ ingresses: [ingress('gone')], services: [web], stale: ['services'] })).toHaveLength(1);
  });

  const controller: Service = {
    metadata: { name: 'traefik', namespace: 'traefik' },
    spec: { type: 'LoadBalancer', clusterIP: '10.0.0.9', ports: [{ port: 443 }] },
    status: { loadBalancer: { ingress: [{ ip: '192.0.2.7' }] } },
  };

  it('asks only the ingress controller inside the cluster or a node, never an address a status merely names', () => {
    const at = (over: Partial<Inventory>) =>
      tlsHosts(inv({ ingresses: [ingress('web')], ...over })).map((h) => h.address);
    expect(at({ services: [controller] })).toEqual(['10.0.0.9']);
    expect(
      at({
        nodes: [{ metadata: { name: 'n' }, status: { addresses: [{ type: 'InternalIP', address: '192.0.2.7' }] } }],
      }),
    ).toEqual(['192.0.2.7']);
    expect(at({})).toEqual([]);
  });

  it('judges the served certificate by its days left, a short-lived one by its share', () => {
    const [host] = tlsHosts(inv({ ingresses: [ingress('web')], services: [controller] }));
    const severity = (lifetimeDays: number, leftDays: number) =>
      evaluateServedCertificates(
        [
          {
            host,
            cert: {
              notBefore: NOW.getTime() + (leftDays - lifetimeDays) * DAY,
              notAfter: NOW.getTime() + leftDays * DAY,
            },
          },
        ],
        NOW,
        { warnDays: 14, criticalDays: 3 },
      ).map((i) => i.severity);
    expect(severity(90, 20)).toEqual([]);
    expect(severity(90, 10)).toEqual(['warning']);
    expect(severity(90, 2)).toEqual(['critical']);
    expect(severity(90, -1)).toEqual(['critical']);
    expect(severity(6, 2)).toEqual([]);
    expect(severity(6, 0.8)).toEqual(['warning']);
  });

  it('leaves a certificate to the cert-manager module, unless an old copy is still served', async () => {
    const expired = { notBefore: NOW.getTime() - 100 * DAY, notAfter: NOW.getTime() - DAY };
    const ids = async (notAfter: number) => {
      const ctx = {
        inv: inv({
          ingresses: [ingress('web')],
          services: [controller, web],
          deployments: [deployment],
          groups: new Set(['cert-manager.io']),
        }),
        now: NOW,
        config: { certWarnDays: 14, certCriticalDays: 3 },
        kube: {
          inCluster: true,
          list: () =>
            Promise.resolve([
              {
                metadata: { name: 'shop', namespace: 'a' },
                spec: { secretName: 'shop-tls' },
                status: { notAfter: new Date(notAfter).toISOString() },
              },
            ]),
        },
      } as unknown as ModuleContext;
      const result = await new RoutesCheck(() => Promise.resolve(expired)).run(ctx, () => true);
      return result.issues.map((i) => i.id);
    };
    expect(await ids(expired.notAfter)).toEqual([]);
    expect(await ids(NOW.getTime() + 80 * DAY)).toEqual(['routes/certificate/shop.example.com']);
  });
});
