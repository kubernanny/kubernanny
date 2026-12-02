import { describe, expect, it } from 'vitest';

import {
  IncidentReport,
  Issue,
  ModuleView,
  NodeRisk,
  Rightsizing,
  UpgradeCheck,
} from '../../core/agent.model';
import { translatorFor } from '../../i18n/translator';
import { changeText } from '../cluster-view';
import { reportText } from '../history-view';
import { sizingViews } from '../tabs/workloads.tab';
import { riskCards, upgradeView } from './resilience-view';

const de = translatorFor('de');
const en = translatorFor('en');
const GI = 1024 ** 3;

const node = (over: Partial<NodeRisk>): NodeRisk => ({
  node: 'n',
  ready: true,
  verdict: 'ok',
  singlePoints: [],
  localData: [],
  etcd: null,
  capacity: { memMove: GI, memFree: 4 * GI, cpuMoveMilli: 100, cpuFreeMilli: 2000, fits: true },
  ...over,
});

describe('riskCards', () => {
  it('puts the worst node first and names what goes offline', () => {
    const cards = riskCards(
      [
        node({ node: 'a' }),
        node({
          node: 'b',
          verdict: 'critical',
          singlePoints: [{ namespace: 'default', kind: 'Deployment', name: 'api', ready: 1 }],
          localData: [
            {
              namespace: 'default',
              pvc: 'data-pg-1',
              storageClass: 'local-path',
              owner: 'Cluster/pg',
              replicated: false,
            },
          ],
          etcd: { members: 3, after: 2, quorum: true },
        }),
      ],
      en,
    );
    expect(cards.map((c) => c.node)).toEqual(['b', 'a']);
    expect(cards[0].tone).toBe('critical');
    expect(cards[0].parts.map((p) => p.title)).toHaveLength(3);
    expect(cards[0].parts[1].lines[0]).toMatchObject({ tone: 'critical' });
    expect(cards[0].parts[1].lines[0].text).toContain('default/data-pg-1');
    expect(cards[1].summary).toBe(en.t('resilience.summaryOk'));
  });

  it('says when the others have no room', () => {
    const [card] = riskCards(
      [
        node({
          verdict: 'critical',
          capacity: { memMove: 8 * GI, memFree: GI, cpuMoveMilli: 0, cpuFreeMilli: 0, fits: false },
        }),
      ],
      de,
    );
    expect(card.summary).toBe(de.t('resilience.summaryRoom'));
    expect(card.parts.at(-1)!.lines.at(-1)!.tone).toBe('critical');
  });
});

describe('upgradeView', () => {
  it('lists what needs doing before what is fine', () => {
    const u: UpgradeCheck = {
      current: 'v1.33.4',
      next: '1.34',
      distribution: 'k3s',
      verdict: 'warning',
      items: [
        { id: 'release', status: 'ok', title: 'A', detail: '' },
        { id: 'pdb', status: 'warning', title: 'B', detail: '', names: ['default/api'] },
        { id: 'backups', status: 'unknown', title: 'C', detail: '' },
      ],
    };
    const v = upgradeView(u, en);
    expect(v.title).toContain('1.34');
    expect(v.items.map((i) => i.title)).toEqual(['B', 'C', 'A']);
    expect(v.items[1]).toMatchObject({ tone: 'muted', icon: 'help-circle-outline' });
    expect(v.items[0].names).toEqual(['default/api']);
  });
});

describe('changeText', () => {
  const issue = {
    id: 'pods:default/api',
    since: '2026-12-02T10:14:00Z',
    change: {
      kind: 'sync',
      at: '2026-12-02T10:00:00Z',
      app: 'api',
      revision: '7c2e9a4',
      rollback: { app: 'api', namespace: 'argocd' },
    },
  } as unknown as Issue;

  it('offers a rollback only where the Argo CD module can do it', () => {
    const none = changeText(issue, [], en)!;
    expect(none.canRollback).toBe(false);
    expect(none.text).toContain('14');
    expect(none.text).toContain('api');
    const mods = [
      { id: 'argocd', rollbacks: [{ app: 'api', namespace: 'argocd' }] },
    ] as unknown as ModuleView[];
    expect(changeText(issue, mods, en)!.canRollback).toBe(true);
  });

  it('is null without a change', () => {
    expect(changeText({ ...issue, change: undefined } as Issue, [], de)).toBeNull();
  });
});

describe('reportText', () => {
  it('writes the incident as plain text with change, cause and actions', () => {
    const r: IncidentReport = {
      issueId: 'pods:default/api',
      title: 'default/api: CrashLoopBackOff',
      severity: 'critical',
      module: 'pods',
      start: '2026-12-02T10:14:00Z',
      end: '2026-12-02T10:44:00Z',
      durationMs: 30 * 60_000,
      silenced: false,
      cause: 'Last exit: Error (code 1)',
      change: {
        kind: 'sync',
        at: '2026-12-02T10:00:00Z',
        minutesBefore: 14,
        app: 'api',
        revision: '7c2e9a4',
      },
      actions: [
        { at: '2026-12-02T10:30:00Z', type: 'rollback', by: 'Pixel', done: 'Rolled back api' },
      ],
    } as IncidentReport;
    const text = reportText(r, 'en', en, new Date('2026-12-02T11:00:00Z'));
    expect(text).toContain('default/api: CrashLoopBackOff');
    expect(text).toContain('30');
    expect(text).toContain('7c2e9a4');
    expect(text).toContain('Last exit: Error (code 1)');
    expect(text).toContain('Rolled back api (Pixel)');
  });
});

describe('sizingViews', () => {
  it('keys rows by workload and marks a limit about to be hit', () => {
    const r: Rightsizing = {
      available: true,
      rows: [
        {
          namespace: 'default',
          kind: 'Deployment',
          name: 'api',
          memPeak: 500 * 1024 ** 2,
          cpuP95Milli: 30,
          memRequest: GI,
          memLimit: 512 * 1024 ** 2,
          cpuRequestMilli: 500,
          suggestions: [
            { what: 'memLimit', from: '512Mi', to: '656Mi', why: '98 %' },
            { what: 'cpuRequest', from: '500m', to: '40m', why: 'p95' },
          ],
          helm: 'resources:\n  requests:\n    cpu: 40m',
        },
      ],
    };
    const v = sizingViews(r, en)['default/Deployment/api'];
    expect(v.suggestions.map((s) => s.tone)).toEqual(['warning', 'muted']);
    expect(v.suggestions[0].label).toContain('656Mi');
    expect(v.helm).toContain('cpu: 40m');
    expect(sizingViews(null, en)).toEqual({});
  });
});
