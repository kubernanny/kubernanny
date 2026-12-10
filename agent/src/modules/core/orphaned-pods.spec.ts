import { describe, expect, it } from 'vitest';

import { emptyInventory, selects } from '../../inventory/inventory';
import { de } from '../../testing/i18n';
import { evaluateOrphanedStatefulSetPods } from './workloads';

const NOW = new Date('2026-12-10T08:00:00Z');
const OLD = { 'app.kubernetes.io/name': 'loki', 'app.kubernetes.io/instance': 'loki-chart' };

const pod = (name: string, labels: Record<string, string>, owner = false) => ({
  metadata: {
    name,
    namespace: 'monitoring',
    labels: { ...labels, 'statefulset.kubernetes.io/pod-name': name },
    ...(owner ? { ownerReferences: [{ kind: 'StatefulSet', name: 'loki-chart', controller: true }] } : {}),
  },
  status: { phase: 'Running' },
});

const sts = (matchLabels: Record<string, string>) => ({
  metadata: { name: 'loki-chart', namespace: 'monitoring' },
  spec: { replicas: 1, selector: { matchLabels } },
});

describe('pods a recreated StatefulSet does not take over', () => {
  it('reports the old pods when the new selector does not match them', () => {
    const inv = emptyInventory(NOW);
    inv.pods = [pod('loki-chart-0', OLD), pod('loki-chart-1', OLD)] as never;
    inv.statefulsets = [sts({ ...OLD, 'app.kubernetes.io/component': 'single-binary' })] as never;
    expect(de(evaluateOrphanedStatefulSetPods(inv))).toEqual([
      expect.objectContaining({
        id: 'workloads/monitoring/StatefulSet/loki-chart/orphaned',
        severity: 'warning',
        title: '2 alte Pods gehören nicht zu StatefulSet monitoring/loki-chart',
        actions: [],
      }),
    ]);
  });

  it('stays quiet for an owned pod, one the selector matches (adopted in a moment), and one without a StatefulSet', () => {
    const inv = emptyInventory(NOW);
    inv.pods = [pod('loki-chart-0', OLD, true)] as never;
    inv.statefulsets = [sts({ app: 'other' })] as never;
    expect(evaluateOrphanedStatefulSetPods(inv)).toEqual([]);
    inv.pods = [pod('loki-chart-0', OLD)] as never;
    inv.statefulsets = [sts(OLD)] as never;
    expect(evaluateOrphanedStatefulSetPods(inv)).toEqual([]);
    inv.statefulsets = [];
    expect(evaluateOrphanedStatefulSetPods(inv)).toEqual([]);
  });

  it('matches label selectors as Kubernetes does', () => {
    const labels = { a: '1', b: '2' };
    expect(selects({ matchLabels: { a: '1' } }, labels)).toBe(true);
    expect(selects({ matchLabels: { a: '2' } }, labels)).toBe(false);
    expect(selects({ matchExpressions: [{ key: 'a', operator: 'In', values: ['1', '3'] }] }, labels)).toBe(true);
    expect(selects({ matchExpressions: [{ key: 'c', operator: 'In', values: [''] }] }, labels)).toBe(false);
    expect(selects({ matchExpressions: [{ key: 'b', operator: 'NotIn', values: ['2'] }] }, labels)).toBe(false);
    expect(selects({ matchExpressions: [{ key: 'c', operator: 'NotIn', values: ['2'] }] }, labels)).toBe(true);
    expect(selects({ matchExpressions: [{ key: 'b', operator: 'Exists' }] }, labels)).toBe(true);
    expect(selects({ matchExpressions: [{ key: 'b', operator: 'DoesNotExist' }] }, labels)).toBe(false);
    expect(selects({ matchExpressions: [{ key: 'b', operator: 'Gt' }] }, labels)).toBe(false);
  });
});
