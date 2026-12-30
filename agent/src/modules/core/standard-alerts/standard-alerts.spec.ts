import { describe, expect, it, vi } from 'vitest';

import { Agent } from '../../../agent';
import { AmAlert, evaluateAlerts } from '../../../checks/alertmanager.check';
import { DemoKubeClient } from '../../../demo/demo-cluster';
import { render } from '../../../i18n/text';
import { Inventory } from '../../../inventory/inventory';
import type { IssueView } from '../../../status/snapshot';
import { StatusService } from '../../../status/status.service';
import { Prometheus, PromSample } from '../../service-proxy';
import type { ModuleView, RunData } from '../../types';
import { dedupeAlerts, recordAlertMatches, recordFiringAlerts } from './alertmanager-dedupe';
import { evaluateOvercommit, evaluateVersions, overcommit } from './inventory-rules';
import { PROM_RULES } from './rules';
import { runPromRules, StandardAlertsCheck } from './standard-alerts.check';

const node = (name: string, ip: string, cpu = '4', memory = '16Gi', kubelet = 'v1.36.6+rke2r1') => ({
  metadata: { name },
  status: {
    addresses: [{ type: 'InternalIP', address: ip }],
    allocatable: { cpu, memory },
    capacity: { pods: '110' },
    nodeInfo: { kubeletVersion: kubelet },
  },
});
const inv = (extra: Partial<Inventory> = {}) =>
  ({
    nodes: [node('n1', '10.0.0.1'), node('n2', '10.0.0.2'), node('n3', '10.0.0.3')],
    pods: [],
    version: { gitVersion: 'v1.36.6+rke2r1' },
    ...extra,
  }) as unknown as Inventory;

const rule = (key: string) => PROM_RULES.find((r) => r.key === key)!;

/** A Prometheus that knows some metric names and answers some queries; everything else is empty. */
function fakeProm(present: string[], answers: Record<string, PromSample[]>) {
  const query = vi.fn(async (expr: string): Promise<PromSample[]> => {
    if (expr.startsWith('group by (__name__)')) {
      return present.map((n) => ({ metric: { __name__: n }, value: 1 }));
    }
    return answers[expr] ?? [];
  });
  return { prom: { query } as unknown as Prometheus, query };
}

const peers = (window: number, now: number): Record<string, PromSample[]> => ({
  [rule('etcd-peer-rtt').query]: [{ metric: { instance: '10.0.0.1:2381', To: 'bbb' }, value: window }],
  [rule('etcd-peer-rtt').extra!.now!]: [{ metric: { instance: '10.0.0.1:2381', To: 'bbb' }, value: now }],
  'max by (server_id, instance, pod) (etcd_server_id)': [
    { metric: { server_id: 'aaa', instance: '10.0.0.1:2381' }, value: 1 },
    { metric: { server_id: 'bbb', instance: '10.0.0.2:2381' }, value: 1 },
  ],
});

describe('standard alerts from Prometheus', () => {
  it('names both etcd members of a slow pair, with the p99 and the 150 ms threshold', async () => {
    const { prom } = fakeProm(['etcd_network_peer_round_trip_time_seconds_bucket'], peers(0.21, 0.24));
    const out = await runPromRules(prom, inv(), { alertmanager: false });
    expect(out.issues).toHaveLength(1);
    const issue = out.issues[0]!;
    expect(issue).toMatchObject({ id: 'standard-alerts/etcd-peer-rtt/n1/n2', severity: 'warning', actions: [] });
    expect(render(issue.title, 'en')).toBe('etcd n1 → n2: network round trip 240 ms');
    expect(render(issue.cause, 'en')).toContain('above 150 ms for 10 minutes (at least 210 ms)');
    expect(out.peers).toEqual([{ from: 'n1', to: 'n2', p99: 0.24 }]);
    expect(out.matches).toEqual([
      { issueId: issue.id, alerts: ['etcdMemberCommunicationSlow'], labels: { instance: '10.0.0.1:2381', To: 'bbb' } },
    ]);
  });

  it('does not alarm on a spike: the window minimum decides, as upstream `for: 10m`', async () => {
    const { prom } = fakeProm(['etcd_network_peer_round_trip_time_seconds_bucket'], peers(0.02, 0.7));
    const out = await runPromRules(prom, inv(), { alertmanager: false });
    expect(out.issues).toEqual([]);
    expect(out.peers[0]?.p99).toBe(0.7);
  });

  it('raises nothing and lists the rule as not checked when its metric is missing, and never runs its query', async () => {
    const { prom, query } = fakeProm([], peers(0.5, 0.5));
    const out = await runPromRules(prom, inv(), { alertmanager: true });
    expect(out.issues).toEqual([]);
    expect(out.states.every((s) => s.state === 'missing')).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('checks the Alertmanager connection only where an Alertmanager exists', async () => {
    const q = rule('prometheus-alertmanager').query;
    const answers = { [q]: [{ metric: { job: 'prometheus', instance: '10.42.0.9:9090' }, value: 0 }] };
    const without = await runPromRules(
      fakeProm(['prometheus_notifications_alertmanagers_discovered'], answers).prom,
      inv(),
      { alertmanager: false },
    );
    expect(without.issues).toEqual([]);
    expect(without.states.find((s) => s.rule.key === 'prometheus-alertmanager')?.state).toBe('not-applicable');
    const withAm = await runPromRules(
      fakeProm(['prometheus_notifications_alertmanagers_discovered'], answers).prom,
      inv(),
      { alertmanager: true },
    );
    expect(withAm.issues.map((i) => i.id)).toEqual(['standard-alerts/prometheus-alertmanager/10.42.0.9:9090']);
  });

  it('judges a filesystem by space and its prediction: critical when full within 4 h, warning within 24 h, nothing for read-only', async () => {
    const r = rule('filesystem');
    const m = (mountpoint: string, instance = '10.0.0.1:9100') => ({ instance, mountpoint });
    const answers = {
      [r.query]: [
        { metric: m('/data'), value: 0.08 },
        { metric: m('/srv'), value: 0.12 },
        { metric: m('/iso'), value: 0.01 },
        { metric: m('/ok'), value: 0.5 },
      ],
      [r.extra!.free30m!]: [
        { metric: m('/data'), value: 0.08 },
        { metric: m('/srv'), value: 0.12 },
        { metric: m('/iso'), value: 0.01 },
        { metric: m('/ok'), value: 0.5 },
      ],
      [r.extra!.in4h!]: [
        { metric: m('/data'), value: -1e9 },
        { metric: m('/srv'), value: 1e9 },
        { metric: m('/ok'), value: -1 },
      ],
      [r.extra!.in24h!]: [
        { metric: m('/data'), value: -1e9 },
        { metric: m('/srv'), value: -1e9 },
        { metric: m('/ok'), value: -1 },
      ],
      [r.extra!.readonly!]: [{ metric: m('/iso'), value: 1 }],
    };
    const out = await runPromRules(
      fakeProm(['node_filesystem_avail_bytes', 'node_filesystem_size_bytes'], answers).prom,
      inv(),
      { alertmanager: false },
    );
    expect(out.issues.map((i) => [i.id, i.severity])).toEqual([
      ['standard-alerts/filesystem/n1/data', 'critical'],
      ['standard-alerts/filesystem/n1/srv', 'warning'],
    ]);
  });
});

/** What histogram_quantile(0.01, …) makes of one client certificate, from the API server's real buckets (Kubernetes 1.23 to 1.38). */
const quantileOf = (secondsLeft: number) => {
  const bounds = [
    0, 1800, 3600, 7200, 21600, 43200, 86400, 172800, 345600, 604800, 2592000, 7776000, 15552000, 31104000,
  ];
  const i = bounds.findIndex((b) => secondsLeft <= b);
  if (i < 0) {
    return bounds.at(-1)!;
  }
  return i === 0 ? 0 : bounds[i - 1]! + 0.01 * (bounds[i]! - bounds[i - 1]!);
};

describe('client certificates (client-certificate)', () => {
  const DAY = 86_400;
  const run = async (value: number) => {
    const { prom } = fakeProm(['apiserver_client_certificate_expiration_seconds_bucket'], {
      [rule('client-certificate').query]: [{ metric: { job: 'apiserver', instance: '10.0.0.1:6443' }, value }],
    });
    return (await runPromRules(prom, inv(), { alertmanager: false })).issues;
  };

  it.each([
    [6.9, 'warning', 'expires within 7 days'],
    [5, 'warning', 'expires within 7 days'],
    [3, 'warning', 'expires within 4 days'],
    [1.5, 'warning', 'expires within 2 days'],
    [0.9, 'critical', 'expires within 24 hours'],
    [0.01, 'critical', 'expires within 24 hours'],
  ])('%d days left: %s, "%s"', async (left, severity, title) => {
    const [issue] = await run(quantileOf(left * DAY));
    expect(issue).toMatchObject({ id: 'standard-alerts/client-certificate/n1/apiserver', severity });
    expect(render(issue!.title, 'en')).toBe(`Client certificate presented to n1 ${title}`);
    expect(render(issue!.explain!, 'en')).toContain('does not name the client');
  });

  it('says that a certificate has expired instead of "in 0 days"', async () => {
    const [issue] = await run(quantileOf(-3600));
    expect(issue!.severity).toBe('critical');
    expect(render(issue!.title, 'en')).toBe('A client presents an expired certificate to n1');
    expect(render(issue!.title, 'de')).toBe('Ein Client zeigt n1 ein abgelaufenes Zertifikat');
    expect(render(issue!.cause, 'en')).toContain('refuses it');
  });

  it('stays quiet for certificates with more than a week left, and when no client used one (NaN)', async () => {
    expect(await run(quantileOf(8 * DAY))).toEqual([]);
    expect(await run(quantileOf(300 * DAY))).toEqual([]);
    expect(await run(Number.NaN)).toEqual([]);
  });
});

describe('CPU throttling (cpu-throttled)', () => {
  const NAMES = ['container_cpu_cfs_throttled_periods_total', 'container_cpu_cfs_periods_total'];
  const apiPod = (name: string, annotations?: Record<string, string>) => ({
    metadata: {
      name,
      namespace: 'shop',
      labels: { 'pod-template-hash': '7d9f' },
      ownerReferences: [{ kind: 'ReplicaSet', name: 'api-7d9f' }],
      ...(annotations ? { annotations } : {}),
    },
    spec: {
      containers: [
        { name: 'api', image: 'api:1', resources: { limits: { cpu: '500m', memory: '256Mi' } } },
        { name: 'sidecar', image: 'proxy:1' },
      ],
    },
  });
  const deployment = (annotations?: Record<string, string>) => ({
    metadata: { name: 'api', namespace: 'shop', ...(annotations ? { annotations } : {}) },
  });
  const world = (opts: { deploy?: Record<string, string>; pod?: Record<string, string> } = {}) =>
    inv({
      pods: [apiPod('api-7d9f-a', opts.pod), apiPod('api-7d9f-b', opts.pod)],
      deployments: [deployment(opts.deploy)],
      statefulsets: [],
      daemonsets: [],
      cronjobs: [],
      jobs: [],
    } as unknown as Partial<Inventory>);
  const series = (pod: string, container: string, value: number) => ({
    metric: { namespace: 'shop', pod, container },
    value,
  });
  const answers = (window: number, hour: number): Record<string, PromSample[]> => ({
    [rule('cpu-throttled').query]: [
      series('api-7d9f-a', 'api', window),
      series('api-7d9f-b', 'api', window - 0.1),
      series('api-7d9f-a', 'sidecar', 0.9),
      series('gone-pod', 'api', 0.9),
    ],
    [rule('cpu-throttled').extra!.hour!]: [
      series('api-7d9f-a', 'api', hour),
      series('api-7d9f-b', 'api', hour - 0.1),
      series('api-7d9f-a', 'sidecar', 0.2),
      series('gone-pod', 'api', 0.9),
    ],
  });

  it('is one hint per workload, from its worst container, with the share of the last hour and its limit', async () => {
    const { prom } = fakeProm(NAMES, {
      ...answers(0.3, 0.42),
      [rule('cpu-throttled').query]: answers(0.3, 0.42)[rule('cpu-throttled').query]!.filter(
        (x) => x.metric.container === 'api',
      ),
    });
    const out = await runPromRules(prom, world(), { alertmanager: false });
    expect(out.issues.map((i) => [i.id, i.severity])).toEqual([
      ['standard-alerts/cpu-throttled/shop/Deployment/api', 'info'],
    ]);
    const issue = out.issues[0]!;
    expect(render(issue.title, 'de')).toBe('shop/api wird gedrosselt: 42 % der Zeit am CPU-Limit von 0,5 Kernen');
    expect(render(issue.title, 'en')).toBe('shop/api is throttled: 42 % of the time at its CPU limit of 0.5 cores');
    expect(render(issue.cause, 'en')).toMatch(/^The kernel stops the container api in 42 % of its CPU periods/);
    expect(render(issue.cause, 'en')).toMatch(
      /Deliberate\? Set the annotation kubernanny\.io\/accept: "cpu-throttled: <reason>" on the workload\.$/,
    );
    expect(out.matches).toContainEqual({
      issueId: issue.id,
      alerts: ['CPUThrottlingHigh'],
      labels: { namespace: 'shop', pod: 'api-7d9f-a', container: 'api' },
    });
  });

  it('says nothing for a burst (the 30-minute minimum) or a quiet hour, nor for a pod that is gone', async () => {
    const only = (a: Record<string, PromSample[]>) => {
      const strip = (l: PromSample[]) => l.filter((x) => x.metric.container === 'api' && x.metric.pod !== 'gone-pod');
      return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, strip(v)]));
    };
    for (const [window, hour] of [
      [0.2, 0.6],
      [0.6, 0.2],
    ] as const) {
      const out = await runPromRules(fakeProm(NAMES, only(answers(window, hour))).prom, world(), {
        alertmanager: false,
      });
      expect(out.issues).toEqual([]);
    }
    const gone = await runPromRules(
      fakeProm(NAMES, {
        [rule('cpu-throttled').query]: [series('gone-pod', 'api', 0.9)],
        [rule('cpu-throttled').extra!.hour!]: [series('gone-pod', 'api', 0.9)],
      }).prom,
      world(),
      { alertmanager: false },
    );
    expect(gone.issues).toEqual([]);
  });

  it("is accepted in the workload's kubernanny.io/accept, and says so when the reason is missing", async () => {
    const reason = 'batch import, the limit protects the other tenants';
    const accepted = await runPromRules(
      fakeProm(NAMES, answers(0.5, 0.5)).prom,
      world({ deploy: { 'kubernanny.io/accept': `root: runit, cpu-throttled: ${reason}` } }),
      { alertmanager: false },
    );
    expect(accepted.issues).toEqual([]);
    expect(accepted.matches).toEqual([]);
    expect(accepted.accepted).toMatchObject([
      { key: 'cpu-throttled', namespace: 'shop', kind: 'Deployment', name: 'api', reason, source: 'workload' },
    ]);
    expect(render(accepted.accepted[0]!.finding, 'de')).toBe('am CPU-Limit gedrosselt (50 %)');

    const fromTemplate = await runPromRules(
      fakeProm(NAMES, answers(0.5, 0.5)).prom,
      world({ pod: { 'kubernanny.io/accept': `cpu-throttled: ${reason}` } }),
      { alertmanager: false },
    );
    expect(fromTemplate.accepted.map((a) => a.source)).toEqual(['pod-template']);

    const noReason = await runPromRules(
      fakeProm(NAMES, answers(0.5, 0.5)).prom,
      world({ deploy: { 'kubernanny.io/accept': 'cpu-throttled:' } }),
      { alertmanager: false },
    );
    expect(noReason.accepted).toEqual([]);
    expect(render(noReason.issues[0]!.cause, 'en')).toMatch(
      /kubernanny\.io\/accept on api names cpu-throttled without a reason, so it still counts\./,
    );
  });
});

describe('CloudNativePG WAL archive (cnpg-archive-lag)', () => {
  const r = rule('cnpg-archive-lag');
  const world = inv({
    jobs: [],
    pods: ['pg-1', 'pg-2'].map((name) => ({
      metadata: {
        name,
        namespace: 'shop',
        ownerReferences: [{ apiVersion: 'postgresql.cnpg.io/v1', kind: 'Cluster', name: 'pg', controller: true }],
      },
    })) as never,
  });
  const at = (value: number | undefined, pod: string) =>
    value === undefined ? [] : [{ metric: { namespace: 'shop', pod }, value }];
  /** Seconds since the last archived segment, segments that waited all the time, their change over the window. */
  async function issues(seconds: number, waiting?: number, growth?: number, pod = 'pg-1') {
    const { prom } = fakeProm([...r.needs], {
      [r.query]: at(seconds, pod),
      [r.extra!.waiting!]: at(waiting, pod),
      [r.extra!.growth!]: at(growth, pod),
    });
    return (await runPromRules(prom, world, { alertmanager: false }, [r])).issues;
  }

  it('is quiet for an idle database, however long ago the last segment was', async () => {
    expect(await issues(9 * 3600, 0, 0)).toEqual([]);
    // A database nobody ever wrote to, and one that has not run for the whole window.
    expect(await issues(-1, 0, 0)).toEqual([]);
    expect(await issues(9 * 3600)).toEqual([]);
  });

  it('is quiet while segments wait but others arrive', async () => {
    expect(await issues(40, 3, 1)).toEqual([]);
    expect(await issues(900, 3, 1)).toEqual([]);
  });

  it('warns when segments wait and none arrives, once per cluster and without actions', async () => {
    const [issue, ...rest] = await issues(47 * 60, 9, 3);
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ id: 'standard-alerts/cnpg-archive-lag/shop/pg', severity: 'warning', actions: [] });
    expect(render(issue!.title, 'en')).toBe('WAL archiving of shop/pg is falling behind');
    expect(render(issue!.cause, 'en')).toMatch(
      /^Nothing has reached the archive for 47 min, although 9 WAL segments are waiting\./,
    );
    expect(render((await issues(-1, 1, 0))[0]!.cause, 'en')).toMatch(
      /^Nothing has ever reached the archive, although 1 WAL segment has been waiting for 15 min\./,
    );
  });

  it('warns about a large backlog, unless it gets smaller', async () => {
    expect(await issues(5, 63, 10)).toEqual([]);
    expect(render((await issues(5, 64, 0))[0]!.cause, 'en')).toMatch(/^At least 64 WAL segments have been waiting/);
    expect(await issues(5, 500, -20)).toEqual([]);
  });

  it('says nothing for a pod that is gone', async () => {
    expect(await issues(3600, 9, 0, 'pg-9')).toEqual([]);
  });

  it('leaves failed archiving to the CloudNativePG module, and hibernated clusters alone', async () => {
    const { prom } = fakeProm([...r.needs], {
      [r.query]: at(3600, 'pg-1'),
      [r.extra!.waiting!]: at(9, 'pg-1'),
    });
    const ids = async (cluster: object) =>
      (
        await new StandardAlertsCheck().run(
          { inv: world, prom, config: {}, now: new Date(), data: { cnpgClusters: [cluster] } } as never,
          () => true,
        )
      ).issues
        .map((i) => i.id)
        .filter((id) => id.includes('cnpg'));
    const metadata = { name: 'pg', namespace: 'shop' };
    const archiving = (status: string) => ({ conditions: [{ type: 'ContinuousArchiving', status }] });
    expect(await ids({ metadata, status: archiving('True') })).toEqual(['standard-alerts/cnpg-archive-lag/shop/pg']);
    expect(await ids({ metadata, status: archiving('False') })).toEqual([]);
    expect(await ids({ metadata: { ...metadata, annotations: { 'cnpg.io/hibernation': 'on' } } })).toEqual([]);
  });
});

describe('standard alerts from the inventory', () => {
  const pod = (cpu: string, memory: string, phase = 'Running') => ({
    metadata: { name: 'p' },
    spec: { containers: [{ name: 'c', image: 'x', resources: { requests: { cpu, memory } } }] },
    status: { phase },
  });

  it('warns when the requests do not fit the cluster without its largest node (KubeCPUOvercommit)', () => {
    // 4 + 4 + 8 cores; without the 8-core node 8 remain. 9 cores requested do not fit, finished pods do not count.
    const i = inv({
      nodes: [node('a', '1', '4', '16Gi'), node('b', '2', '4', '16Gi'), node('c', '3', '8', '32Gi')] as never,
      pods: [pod('9', '8Gi'), pod('20', '1Gi', 'Succeeded')] as never,
    });
    const { issues, matches } = evaluateOvercommit(overcommit(i));
    expect(issues.map((x) => [x.id, x.severity, render(x.title, 'en')])).toEqual([
      ['standard-alerts/overcommit/cpu', 'warning', 'CPU requests: the cluster cannot lose c (113 %)'],
    ]);
    expect(matches).toEqual([{ issueId: 'standard-alerts/overcommit/cpu', alerts: ['KubeCPUOvercommit'], labels: {} }]);
  });

  const owned = (cpu: string, nodeName: string, kind: string, apiVersion: string) => ({
    metadata: { name: `${kind}-${nodeName}`, ownerReferences: [{ kind, apiVersion, name: 'o', uid: 'u' }] },
    spec: { nodeName, containers: [{ name: 'c', image: 'x', resources: { requests: { cpu, memory: '0' } } }] },
    status: { phase: 'Running' },
  });

  it('does not move the pods bound to the failed node: DaemonSets, static pods, Longhorn instance managers', () => {
    // 4 + 4 + 8 cores, without c 8 remain. 7 cores move; c's 3 bound cores go with it.
    const nodes = [node('a', '1', '4', '16Gi'), node('b', '2', '4', '16Gi'), node('c', '3', '8', '32Gi')];
    const bound = [
      owned('1', 'c', 'DaemonSet', 'apps/v1'),
      owned('1', 'c', 'Node', 'v1'),
      owned('1', 'c', 'InstanceManager', 'longhorn.io/v1beta2'),
    ];
    const i = inv({ nodes: nodes as never, pods: [pod('7', '1Gi'), ...bound] as never });
    const [cpu] = overcommit(i);
    expect([cpu.node, cpu.requested, cpu.remaining]).toEqual(['c', 7, 8]);
    expect(evaluateOvercommit(overcommit(i)).issues).toEqual([]);

    // A kind of the same name from another API group is no proof: it counts as moving.
    const foreign = inv({
      nodes: nodes as never,
      pods: [pod('7', '1Gi'), owned('3', 'c', 'InstanceManager', 'example.com/v1')] as never,
    });
    expect(evaluateOvercommit(overcommit(foreign)).issues.map((x) => render(x.title, 'en'))).toEqual([
      'CPU requests: the cluster cannot lose c (125 %)',
    ]);
  });

  it('tries every node: the largest is not always the one whose loss hurts most', () => {
    // a 4 cores, b 4, c 5, with 3 cores bound to c. Losing c leaves 8 for the 7 that move: fits.
    // Losing a leaves 9, but nothing is bound to a, so all 10 must fit there: they do not.
    const i = inv({
      nodes: [node('a', '1', '4', '16Gi'), node('b', '2', '4', '16Gi'), node('c', '3', '5', '32Gi')] as never,
      pods: [pod('7', '1Gi'), owned('3', 'c', 'DaemonSet', 'apps/v1')] as never,
    });
    const [cpu] = overcommit(i);
    expect([cpu.node, cpu.requested, cpu.remaining]).toEqual(['a', 10, 9]);
    expect(evaluateOvercommit(overcommit(i)).issues.map((x) => render(x.title, 'en'))).toEqual([
      'CPU requests: the cluster cannot lose a (111 %)',
    ]);
  });

  it('never reports overcommit for a single node: there is nothing to fail over to', () => {
    expect(
      evaluateOvercommit(
        overcommit(inv({ nodes: [node('a', '1', '1', '1Gi')] as never, pods: [pod('4', '8Gi')] as never })),
      ).issues,
    ).toEqual([]);
  });

  it('gives a hint for different minor versions', () => {
    expect(evaluateVersions(inv()).issues).toEqual([]);
    const mixed = inv({ nodes: [node('a', '1'), node('b', '2', '4', '16Gi', 'v1.35.2+rke2r1')] as never });
    expect(evaluateVersions(mixed).issues.map((x) => [x.severity, render(x.title, 'en')])).toEqual([
      ['info', 'Different Kubernetes versions in the cluster (1.35, 1.36)'],
    ]);
  });
});

describe('Alertmanager duplicates', () => {
  const view = (id: string, issueIds: string[]): ModuleView =>
    ({
      id,
      status: 'warning',
      issueIds,
      workloads: {
        ready: 1,
        total: 1,
        items: [{ kind: 'StatefulSet', namespace: 'monitoring', name: 'am', ready: 1, desired: 1 }],
      },
    }) as unknown as ModuleView;
  const asView =
    (module: string) =>
    (i: ReturnType<typeof evaluateAlerts>[number]): [string, IssueView] => [i.id, { ...i, module, since: '' }];
  const slow: AmAlert = {
    labels: {
      alertname: 'etcdMemberCommunicationSlow',
      severity: 'warning',
      instance: '10.0.0.1:2381',
      To: 'bbb',
      job: 'kube-etcd',
    },
  };
  const otherPair: AmAlert = {
    labels: {
      alertname: 'etcdMemberCommunicationSlow',
      severity: 'warning',
      instance: '10.0.0.3:2381',
      To: 'aaa',
      job: 'kube-etcd',
    },
  };
  const notReady: AmAlert = { labels: { alertname: 'KubeNodeNotReady', severity: 'warning', node: 'n2' } };
  const builtIn: IssueView = {
    id: 'standard-alerts/etcd-peer-rtt/n1/n2',
    check: 'standard-alerts',
    module: 'standard-alerts',
    severity: 'warning',
    title: { $t: 'raw', p: { text: 'slow' } } as never,
    cause: { $t: 'std.etcdLeaderChanges.cause' } as never,
    actions: [],
    since: '',
  };

  function setup(alerts: AmAlert[], extra: IssueView[] = []) {
    const data: RunData = {};
    recordFiringAlerts(data, alerts);
    recordAlertMatches(data, [
      {
        issueId: builtIn.id,
        alerts: ['etcdMemberCommunicationSlow'],
        labels: { instance: '10.0.0.1:2381', To: 'bbb' },
      },
    ]);
    const byId = new Map<string, IssueView>([
      [builtIn.id, builtIn],
      ...extra.map((i): [string, IssueView] => [i.id, i]),
      ...evaluateAlerts(alerts).map(asView('alertmanager')),
    ]);
    const am = view(
      'alertmanager',
      [...byId.keys()].filter((id) => id.startsWith('alertmanager/')),
    );
    dedupeAlerts(byId, [am], data, inv());
    return { byId, am };
  }

  it('shows the same alert once: the built-in issue stays and says Alertmanager fires it too', () => {
    const { byId, am } = setup([slow]);
    expect([...byId.keys()]).toEqual([builtIn.id]);
    expect(render(byId.get(builtIn.id)!.cause, 'en')).toMatch(
      / Alertmanager fires this too \(etcdMemberCommunicationSlow\)\.$/,
    );
    expect(am).toMatchObject({ issueIds: [], status: 'ok' });
  });

  it('keeps an alert with other labels, and rebuilds the grouped issue from what is left', () => {
    const { byId, am } = setup([slow, otherPair]);
    const left = byId.get('alertmanager/etcdMemberCommunicationSlow');
    expect(render(left!.title, 'en')).toBe('etcdMemberCommunicationSlow (10.0.0.3:2381)');
    expect(am.issueIds).toEqual(['alertmanager/etcdMemberCommunicationSlow']);
  });

  it('also merges alerts the older checks raise under their own ids (KubeNodeNotReady -> nodes/<node>/not-ready)', () => {
    const nodes: IssueView = { ...builtIn, id: 'nodes/n2/not-ready', module: 'nodes', check: 'nodes' };
    const { byId } = setup([notReady], [nodes]);
    expect(byId.has('alertmanager/KubeNodeNotReady')).toBe(false);
    expect(render(byId.get('nodes/n2/not-ready')!.cause, 'en')).toContain('(KubeNodeNotReady)');
  });

  it('leaves an alert alone when Kubernanny has no issue for it', () => {
    const { byId } = setup([notReady]);
    expect(byId.has('alertmanager/KubeNodeNotReady')).toBe(true);
    expect(render(byId.get(builtIn.id)!.cause, 'en')).not.toContain('Alertmanager');
  });
});

describe('switches', () => {
  async function run(env: Record<string, string>) {
    const saved = { ...process.env };
    Object.assign(process.env, { CHECK_INTERVAL_SECONDS: '3600', ...env });
    try {
      const kube = new DemoKubeClient(undefined, 'warning');
      const gets = vi.spyOn(kube, 'get');
      const moduleRef = new Agent({ kube: kube });
      const status = moduleRef.get(StatusService);
      await status.refresh();
      const snapshot = status.snapshot();
      await moduleRef.close();
      return { snapshot, queries: gets.mock.calls.map(([p]) => decodeURIComponent(String(p))) };
    } finally {
      process.env = saved;
    }
  }

  it('Prometheus locked off: no standard-alert query, the inventory rules still run and the sheet says what needs Prometheus', async () => {
    const { snapshot, queries } = await run({ DISABLED_MODULES: 'prometheus' });
    expect(
      queries.filter((q) => PROM_RULES.some((r) => q.includes(r.query)) || q.includes('group by (__name__)')),
    ).toEqual([]);
    const m = snapshot.modules.find((x) => x.id === 'standard-alerts')!;
    expect(m.status).toBe('ok');
    expect(m.stats.at(-1)).toMatchObject({ value: { $t: 'std.needsPrometheus' } });
  });

  it('checks.disabled: [standard-alerts] runs nothing of it', async () => {
    const { snapshot, queries } = await run({ DISABLED_MODULES: 'standard-alerts' });
    expect(snapshot.modules.map((m) => m.id)).not.toContain('standard-alerts');
    expect(snapshot.issues.filter((i) => i.id.startsWith('standard-alerts/'))).toEqual([]);
    expect(queries.filter((q) => q.includes('etcd_network_peer_round_trip'))).toEqual([]);
  });
});
