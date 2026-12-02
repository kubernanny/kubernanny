import { describe, expect, it } from 'vitest';

import { docsUrl, exploreUrl, logPods, syncTargets } from '../cluster/cluster-view';
import { Issue, LogPage } from '../core/agent.model';
import { filterLogPage } from '../core/demo/demo-agent';
import { messageOf, viewLine } from './logs-modal';

const issue = (over: Partial<Issue>): Issue => ({
  id: 'traefik/errors/r',
  check: 'traefik',
  module: 'traefik',
  severity: 'warning',
  title: 't',
  cause: 'c',
  actions: [],
  since: '2026-12-02T18:00:00.000Z',
  ...over,
});

describe('issue explanations and log links', () => {
  it('links only docs sections of the expected shape', () => {
    expect(docsUrl('checks#traefik-ingress-nginx-traefik-ingress-nginx')).toBe(
      'https://kubernanny.app/docs/checks#traefik-ingress-nginx-traefik-ingress-nginx',
    );
    expect(docsUrl('https://evil.example')).toBeNull();
    expect(docsUrl(undefined)).toBeNull();
  });

  it("takes the pods from the issue's log context, else from its logs actions", () => {
    expect(logPods(issue({ logs: { namespace: 'd', pods: ['a', 'b'], from: '' } }))).toEqual([
      'a',
      'b',
    ]);
    expect(
      logPods(
        issue({
          actions: [
            { type: 'logs', namespace: 'd', pod: 'p1', container: 'c' },
            { type: 'logs', namespace: 'd', pod: 'p1', container: 'c', previous: true },
          ],
        }),
      ),
    ).toEqual(['p1']);
    expect(logPods(issue({}))).toEqual([]);
  });

  it('builds a Grafana Explore link with a Loki query and the time from 10 minutes before the problem', () => {
    const url = exploreUrl(
      {
        context: true,
        browse: false,
        source: 'loki',
        grafana: { url: 'https://grafana.example', datasource: 'loki' },
      },
      issue({
        logs: { namespace: 'default', pods: ['web-1', 'web.2'], from: '2026-12-02T18:05:00.000Z' },
      }),
    )!;
    expect(url.startsWith('https://grafana.example/explore?schemaVersion=1&orgId=1&panes=')).toBe(
      true,
    );
    const panes = JSON.parse(decodeURIComponent(url.split('panes=')[1]!));
    expect(panes.a.queries[0].expr).toBe('{namespace="default", pod=~"web-1|web\\\\.2"}');
    expect(panes.a.range.from).toBe(String(Date.parse('2026-12-02T17:55:00.000Z')));
    expect(exploreUrl({ context: true, browse: false, source: 'loki' }, issue({}))).toBeNull();
  });
});

describe('log lines in the app', () => {
  it('shows the message of a JSON line with its context, and other lines as they are', () => {
    expect(
      messageOf('{"level":"info","context":"SSR","message":"SSR render took 298.40 ms"}'),
    ).toBe('[SSR] SSR render took 298.40 ms');
    expect(messageOf('plain text')).toBe('plain text');
  });

  it('shows local times, and the pod only when lines come from several', () => {
    const line = viewLine(
      { time: '2026-12-02T18:18:38.979Z', pod: 'web-1', level: 'error', text: '{"message":"x"}' },
      'de',
      true,
    );
    expect(line).toMatchObject({ level: 'error', text: 'x', pod: 'web-1' });
    expect(line.time).toMatch(/^\d\d:\d\d:\d\d$/);
  });

  it('filters a recorded page in the demo like the agent', () => {
    const page: LogPage = {
      source: 'loki',
      more: false,
      from: '',
      to: '',
      lines: [
        { time: '2026-12-02T18:02:00.000Z', pod: 'p', level: 'error', text: 'ECONNREFUSED' },
        { time: '2026-12-02T18:01:00.000Z', pod: 'p', level: 'info', text: 'ok' },
      ],
    };
    expect(filterLogPage(page, 'econn', '', '').lines).toHaveLength(1);
    expect(filterLogPage(page, '', 'error', '').lines.map((l) => l.text)).toEqual(['ECONNREFUSED']);
    expect(
      filterLogPage(page, '', '', '2026-12-02T18:02:00.000Z').lines.map((l) => l.text),
    ).toEqual(['ok']);
  });
});

describe('sync from the workloads tab', () => {
  it('offers the sync of apps ready to sync and of issues that carry one, by namespace and app', () => {
    const targets = syncTargets({
      modules: [
        {
          pendingSyncs: [
            {
              id: 'argocd/argocd/web/sync',
              namespace: 'argocd',
              app: 'web',
              canSync: true,
              resources: [],
              images: [],
            },
            {
              id: 'argocd/argocd/off/sync',
              namespace: 'argocd',
              app: 'off',
              canSync: false,
              resources: [],
              images: [],
            },
          ],
        },
      ],
      issues: [
        {
          id: 'argocd/argocd/api/sync',
          actions: [{ type: 'argocd-sync', namespace: 'argocd', app: 'api' }],
        },
      ],
    } as never);
    expect(targets).toEqual({
      'argocd/web': { id: 'argocd/argocd/web/sync', app: 'web' },
      'argocd/api': { id: 'argocd/argocd/api/sync', app: 'api' },
    });
  });
});
