import { describe, expect, it } from 'vitest';

import type { ArgoApplication } from '../checks/argocd.check';
import type { Inventory } from '../inventory/inventory';
import type { IssueView } from '../status/snapshot';
import { annotateChanges } from './changes';

const at = (min: number) => new Date(Date.parse('2026-12-02T12:00:00Z') + min * 60_000).toISOString();

const issue = (id: string, since: string, over: Partial<IssueView> = {}) =>
  ({
    id,
    since,
    severity: 'critical',
    check: 'pods',
    module: 'pods',
    title: 't',
    cause: 'c',
    actions: [],
    ...over,
  }) as unknown as IssueView;

const inv = {
  deployments: [
    {
      metadata: { name: 'web', namespace: 'shop', annotations: { 'deployment.kubernetes.io/revision': '7' } },
      spec: { template: { spec: { containers: [{ name: 'web', image: 'ghcr.io/acme/web:2026-12-02-1' }] } } },
    },
  ],
  statefulsets: [],
  daemonsets: [],
  pods: [
    {
      metadata: {
        name: 'web-abc12-x1',
        namespace: 'shop',
        creationTimestamp: at(-8),
        labels: { 'pod-template-hash': 'abc12' },
        ownerReferences: [{ kind: 'ReplicaSet', name: 'web-abc12' }],
      },
    },
  ],
} as unknown as Inventory;

const app = {
  metadata: { name: 'shop', namespace: 'argocd' },
  spec: { syncPolicy: {} },
  status: {
    sync: { status: 'Synced', revision: '0123456789abcdef0123456789abcdef01234567' },
    operationState: { phase: 'Succeeded', finishedAt: at(-10) },
    resources: [{ kind: 'Deployment', namespace: 'shop', name: 'web' }],
  },
} as unknown as ArgoApplication;

describe('what changed before an issue', () => {
  it('names the sync that rolled out the new revision, with revision, image and how long before', () => {
    const [out] = annotateChanges([issue('pods/shop/Deployment/web', at(0))], inv, [app]);
    expect(out!.change).toEqual({
      kind: 'sync',
      at: at(-10),
      minutesBefore: 10,
      app: 'shop',
      revision: '0123456',
      image: '2026-12-02-1',
      workload: { namespace: 'shop', kind: 'Deployment', name: 'web' },
      rollback: { namespace: 'argocd', app: 'shop' },
    });
  });

  it('names the rollout when no Argo CD app manages the workload', () => {
    const [out] = annotateChanges([issue('workloads/shop/Deployment/web', at(5))], inv, []);
    expect(out!.change).toMatchObject({ kind: 'rollout', revision: '7', minutesBefore: 13 });
  });

  it('says nothing when the change was long before, after the issue began, or for hints', () => {
    expect(annotateChanges([issue('pods/shop/Deployment/web', at(90))], inv, [app])[0]!.change).toBeUndefined();
    expect(annotateChanges([issue('pods/shop/Deployment/web', at(-20))], inv, [app])[0]!.change).toBeUndefined();
    expect(
      annotateChanges([issue('pods/shop/Deployment/web', at(0), { severity: 'info' })], inv, [app])[0]!.change,
    ).toBeUndefined();
  });

  it("finds the sync of an Argo CD app's own issue", () => {
    const [out] = annotateChanges([issue('argocd/argocd/shop/health', at(3))], inv, [app]);
    expect(out!.change).toMatchObject({ kind: 'sync', app: 'shop', minutesBefore: 13 });
  });
});
