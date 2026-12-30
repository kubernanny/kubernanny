import { describe, expect, it } from 'vitest';

import { emptyInventory } from '../inventory/inventory';
import { upgradeCheck } from './upgrade';

describe('upgrade check: etcd', () => {
  const etcd = (id: string) =>
    upgradeCheck(
      emptyInventory(new Date()),
      [{ id, severity: 'warning', title: { $t: 'etcdSnapshots.onlyLocal.title' } }] as never,
      [],
      [],
      new Date(),
      false,
    ).items.find((i) => i.id === 'etcd');

  it('takes a local snapshot as the way back, but not a missing one', () => {
    expect(etcd('etcd/snapshot-local')?.status).toBe('ok');
    expect(etcd('etcd/snapshots')?.status).toBe('critical');
  });
});
