import { describe, expect, it } from 'vitest';

import type { Principal } from '../auth/devices.service';
import type { Issue } from '../checks/types';
import type { Config } from '../config';
import type { Detected } from '../discovery/discovery';
import type { Inventory } from '../inventory/inventory';
import { KubeClient, KubeError } from '../kube/kube-client';
import { levelOf, logql, page, parseKubeletLog, parseLoki } from './log-lines';
import { LogsService } from './logs.service';

const WHO = { kind: 'device', id: 'd1', name: 'Phone' } as Principal;

describe('log lines', () => {
  it('reads the level of JSON, logfmt and plain lines', () => {
    expect(levelOf('{"level":"info","message":"SSR render took 298.40 ms"}')).toBe('info');
    expect(levelOf('{"level":50,"msg":"boom"}')).toBe('error');
    expect(levelOf('ts=1 level=warn msg="slow"')).toBe('warn');
    expect(levelOf('ERROR Instagram API answered 400')).toBe('error');
    expect(levelOf('listening on :8080')).toBe('plain');
  });

  it('reads kubelet lines newest first, with ms times, and skips continuation lines', () => {
    const lines = parseKubeletLog(
      '2026-12-02T18:18:38.979212345Z {"level":"info","message":"a"}\n    at foo\n2026-12-02T18:18:43.047Z ERROR b\n',
      'web-1',
    );
    expect(lines.map((l) => [l.time, l.level, l.pod])).toEqual([
      ['2026-12-02T18:18:43.047Z', 'error', 'web-1'],
      ['2026-12-02T18:18:38.979Z', 'info', 'web-1'],
    ]);
  });

  it("reads Loki's streams and ignores what does not look like one", () => {
    const body = {
      data: {
        result: [
          {
            stream: { pod: 'web-1', container: 'web' },
            values: [
              ['1764699518979000000', 'ERROR x'],
              [1, 'bad'],
            ],
          },
          { stream: 'nonsense' },
        ],
      },
    };
    expect(parseLoki(body)).toEqual([
      { time: '2025-12-02T18:18:38.979Z', pod: 'web-1', container: 'web', level: 'error', text: 'ERROR x' },
    ]);
    expect(parseLoki({ data: { result: 'x' } })).toEqual([]);
  });

  it('builds a LogQL selector with quoted pods and a case-insensitive search', () => {
    expect(logql('default', ['web-1', 'web.2'], 'Time "out"')).toBe(
      '{namespace="default", pod=~"web-1|web\\\\.2"} |~ "(?i)Time \\"out\\""',
    );
  });

  it('filters a page by text and level', () => {
    const lines = parseKubeletLog('2026-12-02T18:00:00Z info a\n2026-12-02T18:00:01Z ERROR timeout b\n', 'p');
    expect(page(lines, { level: 'error' }).lines.map((l) => l.text)).toEqual(['ERROR timeout b']);
    expect(page(lines, { q: 'A' }).lines.map((l) => l.text)).toEqual(['info a']);
  });
});

describe('LogsService', () => {
  const now = Date.now();
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  const pod = (name: string) =>
    ({
      metadata: {
        name,
        namespace: 'default',
        labels: { 'pod-template-hash': 'h1' },
        ownerReferences: [{ kind: 'ReplicaSet', name: 'web-h1' }],
      },
      spec: { containers: [{ name: 'web' }] },
    }) as never;
  const inv = { pods: [pod('web-h1-a'), pod('web-h1-b')] } as unknown as Inventory;
  const issue: Issue = {
    id: 'traefik/errors/r',
    check: 'traefik',
    severity: 'warning',
    title: { $t: 'raw', p: { text: 'x' } } as never,
    cause: { $t: 'raw', p: { text: 'x' } } as never,
    actions: [],
    logs: { namespace: 'default', pods: ['web-h1-a'], from: iso(5 * 60_000) },
  };

  class FakeKube extends KubeClient {
    readonly reads: string[] = [];
    override text(path: string): Promise<string> {
      this.reads.push(path);
      return Promise.resolve(
        `${iso(20 * 60_000)} {"level":"info","message":"old"}\n${iso(60_000)} {"level":"error","message":"upstream timed out"}\n`,
      );
    }
  }

  const service = (config: Partial<Config>, kube = new FakeKube(), detected: Detected[] = []) =>
    new LogsService(
      kube,
      { logsContext: true, ...config } as Config,
      () => ({ inv, detected }),
      (id) => (id === issue.id ? issue : undefined),
      () => true,
    );

  it('reads the pods an open issue names, from shortly before the problem, from the kubelet without Loki', async () => {
    const kube = new FakeKube();
    const out = await service({}, kube).context(issue.id, {}, WHO);
    expect(out.source).toBe('kubernetes');
    expect(out.lines.map((l) => l.text)).toEqual(['{"level":"error","message":"upstream timed out"}']);
    expect(kube.reads).toHaveLength(1);
    expect(kube.reads[0]).toContain('/namespaces/default/pods/web-h1-a/log?');
    expect(kube.reads[0]).toContain('container=web');
  });

  it('says when nothing could be read, and takes a container that has not started as empty', async () => {
    const failing = (status: number) => {
      const kube = new FakeKube();
      kube.text = () => Promise.reject(new KubeError(status, 'no'));
      return service({}, kube).context(issue.id, {}, WHO);
    };
    await expect(failing(403)).rejects.toMatchObject({ status: 403 });
    expect((await failing(400)).lines).toEqual([]);
  });

  it('refuses unknown issues, and everything when switched off', async () => {
    await expect(service({}).context('nope', {}, WHO)).rejects.toMatchObject({ status: 404 });
    await expect(service({ logsContext: false }).context(issue.id, {}, WHO)).rejects.toMatchObject({ status: 403 });
    expect(() => service({}).workloads()).toThrow();
  });

  it('browses only workloads from the inventory, when switched on', async () => {
    const s = service({ logsBrowse: true });
    expect(s.workloads()).toEqual([{ namespace: 'default', kind: 'Deployment', name: 'web', pods: 2 }]);
    const out = await s.search(
      { namespace: 'default', kind: 'Deployment', name: 'web' },
      { q: 'timed', minutes: 60 },
      WHO,
    );
    expect(out.lines).toHaveLength(2);
    await expect(s.search({ namespace: 'default', kind: 'Deployment', name: 'other' }, {}, WHO)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("makes a log context from an issue's logs actions", () => {
    expect(
      LogsService.contextOf({
        ...issue,
        logs: undefined,
        actions: [{ type: 'logs', namespace: 'shop', pod: 'api-1', container: 'api' }],
      }),
    ).toEqual({ namespace: 'shop', pods: ['api-1'], from: '' });
  });

  it('names Grafana for links, from GRAFANA_URL or the detected ingress', () => {
    expect(service({ grafanaUrl: 'https://grafana.example' }).features().grafana).toEqual({
      url: 'https://grafana.example',
      datasource: 'loki',
    });
    const detected = [
      { entry: { id: 'grafana' }, links: [{ label: 'g', url: 'https://g.example/' }], services: [] },
    ] as never;
    expect(service({}, new FakeKube(), detected).features().grafana?.url).toBe('https://g.example');
    expect(service({ demo: 'broken' } as never, new FakeKube(), detected).features().grafana).toBeUndefined();
  });
});
