import { describe, expect, it } from 'vitest';

import type { ArgoApplication } from '../checks/argocd.check';
import { argoStates, revisionOf } from './workloads';

const pod = (name: string, hash: string, created: string) =>
  ({ metadata: { name, labels: { 'pod-template-hash': hash }, creationTimestamp: created } }) as never;

describe('workload revision', () => {
  it("takes the newest pod's revision and since when its oldest pod runs, with the Deployment's revision number", () => {
    const w = { metadata: { name: 'web', annotations: { 'deployment.kubernetes.io/revision': '14' } } } as never;
    const pods = [
      pod('web-old-1', 'old', '2026-11-01T10:00:00Z'),
      pod('web-new-1', 'new', '2026-12-01T10:00:00Z'),
      pod('web-new-2', 'new', '2026-12-01T10:02:00Z'),
    ];
    expect(revisionOf('Deployment', w, pods)).toEqual({
      number: '14',
      since: '2026-12-01T10:00:00Z',
      current: 2,
      total: 3,
    });
  });

  it('uses controller-revision-hash for StatefulSets and DaemonSets', () => {
    const p = {
      metadata: {
        name: 'db-0',
        labels: { 'controller-revision-hash': 'db-5f' },
        creationTimestamp: '2026-12-02T08:00:00Z',
      },
    } as never;
    expect(revisionOf('StatefulSet', { metadata: { name: 'db' } } as never, [p])).toEqual({
      since: '2026-12-02T08:00:00Z',
      current: 1,
      total: 1,
    });
  });
});

describe('Argo CD state per workload', () => {
  it('maps the workloads an app manages to its sync state, last sync and short revision', () => {
    const app = {
      metadata: { name: 'shop', namespace: 'argocd' },
      spec: { syncPolicy: {} },
      status: {
        sync: { status: 'OutOfSync', revision: '0123456789abcdef0123456789abcdef01234567' },
        operationState: { phase: 'Succeeded', finishedAt: '2026-12-01T09:00:00Z' },
        resources: [
          { kind: 'Deployment', namespace: 'shop', name: 'web' },
          { kind: 'Service', namespace: 'shop', name: 'web' },
        ],
      },
    } as unknown as ArgoApplication;
    const states = argoStates([app]);
    expect([...states.keys()]).toEqual(['shop/Deployment/web']);
    expect(states.get('shop/Deployment/web')).toEqual({
      app: 'shop',
      namespace: 'argocd',
      sync: 'OutOfSync',
      automated: false,
      pending: true,
      lastSyncAt: '2026-12-01T09:00:00Z',
      lastSyncPhase: 'Succeeded',
      revision: '0123456',
    });
  });
});
