import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/standalone';
import { describe, expect, it } from 'vitest';

import { LogsModal } from '../ui/logs-modal';
import { ClusterConfig } from './agent.model';
import { AgentClient } from './agent-client.service';
import { ClusterDataStore } from './cluster-data.store';

const cluster = { id: 'a' } as ClusterConfig;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Answers by hand, in any order. */
function pending() {
  const calls: { ask: unknown; answer: (v: unknown) => void; fail: (e: Error) => void }[] = [];
  const call = (_: ClusterConfig, ...ask: unknown[]) =>
    new Promise((answer, fail) => calls.push({ ask: ask.at(-1), answer, fail }));
  return { calls, call };
}

describe('an answer that arrives after a newer question', () => {
  it('does not replace the chart of the range chosen since', async () => {
    const { calls, call } = pending();
    TestBed.configureTestingModule({
      providers: [ClusterDataStore, { provide: AgentClient, useValue: { history: call } }],
    });
    const store = TestBed.inject(ClusterDataStore);
    store.use(cluster);
    store.need('history');
    store.setHours(24);
    expect(calls.map((c) => c.ask)).toEqual([6, 24]);
    calls[1]!.answer('24 h');
    await settled();
    calls[0]!.answer('6 h');
    await settled();
    expect(store.history()).toEqual({ value: '24 h', error: null, loading: false });
  });

  it('does not put the error of the cluster left behind on the new one', async () => {
    const { calls, call } = pending();
    TestBed.configureTestingModule({
      providers: [ClusterDataStore, { provide: AgentClient, useValue: { nodes: call } }],
    });
    const store = TestBed.inject(ClusterDataStore);
    store.use(cluster);
    store.need('nodes');
    store.use({ id: 'b' } as ClusterConfig);
    calls[0]!.fail(new Error('gone'));
    await settled();
    expect(store.nodes()).toEqual({ value: null, error: null, loading: false });
  });

  it('does not show log lines of a filter changed since', async () => {
    const { calls, call } = pending();
    TestBed.configureTestingModule({
      providers: [
        { provide: AgentClient, useValue: { logSearch: call } },
        { provide: ModalController, useValue: {} },
      ],
    });
    TestBed.overrideComponent(LogsModal, { set: { imports: [], template: '' } });
    const modal = TestBed.createComponent(LogsModal).componentInstance;
    Object.assign(modal, {
      cluster,
      mode: 'search',
      target: { namespace: 'n', kind: 'Deployment', name: 'w' },
    });
    const line = (text: string) => ({ time: '', pod: 'p', level: 'plain', text });
    await settled();
    void modal.setLevel('error');
    void modal.setLevel('warn');
    calls.at(-1)!.answer({ lines: [line('warn')], more: false });
    await settled();
    calls.at(-2)!.fail(new Error('late'));
    await settled();
    expect(modal.page().map((l) => l.text)).toEqual(['warn']);
    expect(modal.error()).toBeNull();
    expect(modal.loading()).toBe(false);
  });
});
