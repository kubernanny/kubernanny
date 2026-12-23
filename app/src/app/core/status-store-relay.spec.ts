import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { AgentInfo, ClusterConfig } from './agent.model';
import { AgentClient } from './agent-client.service';
import { ClusterStore } from './cluster-store.service';
import { adoptedRelay } from './relay-route';
import { StatusStore } from './status-store.service';

describe('adoptedRelay', () => {
  it('takes the relay an agent names, clears it when the agent has none, and ignores old agents', () => {
    expect(
      adoptedRelay({}, { relay: { url: 'https://relay.kubernanny.app', connected: true } }),
    ).toEqual({ relayUrl: 'https://relay.kubernanny.app' });
    expect(
      adoptedRelay(
        { relayUrl: 'https://relay.kubernanny.app' },
        { relay: { url: 'https://relay.kubernanny.app', connected: false } },
      ),
    ).toBeNull();
    expect(adoptedRelay({ relayUrl: 'https://r.example' }, { relay: null })).toEqual({
      relayUrl: undefined,
    });
    expect(adoptedRelay({}, { relay: { url: 'http://evil.example', connected: true } })).toBeNull();
  });
});

describe('StatusStore learns the relay in the background', () => {
  it('asks /info after a good status and stores the relay, at most once an hour', async () => {
    const cluster: ClusterConfig = {
      id: 'c1',
      name: 'home',
      url: 'http://10.0.0.5',
      agentKey: 'k',
      deviceKey: 'd',
      deviceId: 'x',
    };
    let infos = 0;
    const saved: ClusterConfig[] = [];
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AgentClient,
          useValue: {
            status: async () => ({ cluster: 'home', light: 'green' }),
            info: async (): Promise<Partial<AgentInfo>> => {
              infos++;
              return { relay: { url: 'https://relay.kubernanny.app', connected: true } };
            },
          },
        },
        {
          provide: ClusterStore,
          useValue: {
            loaded: Promise.resolve(),
            clusters: () => [cluster],
            find: () => saved.at(-1) ?? cluster,
            update: async (_id: string, change: Partial<ClusterConfig>) => {
              saved.push({ ...cluster, ...change });
              return saved.at(-1);
            },
          },
        },
      ],
    });
    const store = TestBed.inject(StatusStore);
    await store.refresh(cluster);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await store.refresh(cluster);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(infos).toBe(1);
    expect(saved).toEqual([{ ...cluster, relayUrl: 'https://relay.kubernanny.app' }]);
  });
});

describe('StatusStore.refreshAll', () => {
  it('joins a question under way (resume and the widget button together), but force always asks', async () => {
    const cluster: ClusterConfig = {
      id: 'c1',
      name: 'home',
      url: 'http://10.0.0.5',
      agentKey: 'k',
      deviceKey: 'd',
      deviceId: 'x',
      demo: 'healthy',
    };
    let calls = 0;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AgentClient,
          useValue: {
            status: async () => {
              calls++;
              return { cluster: 'home', light: 'green' };
            },
          },
        },
        {
          provide: ClusterStore,
          useValue: { loaded: Promise.resolve(), clusters: () => [cluster], find: () => cluster },
        },
      ],
    });
    const store = TestBed.inject(StatusStore);
    await Promise.all([store.refreshAll(), store.refreshAll()]);
    expect(calls).toBe(1);
    await store.refreshAll();
    expect(calls).toBe(2);
    await Promise.all([store.refreshAll(), store.refreshAll(true)]);
    expect(calls).toBe(4);
  });

  const cluster = (id: string): ClusterConfig => ({
    id,
    name: id,
    url: `http://${id}`,
    agentKey: id,
    deviceKey: 'd',
    deviceId: 'x',
    demo: 'healthy',
  });
  const setup = (status: (c: ClusterConfig, force: boolean) => Promise<unknown>, ids = ['a']) => {
    const list = ids.map(cluster);
    TestBed.configureTestingModule({
      providers: [
        { provide: AgentClient, useValue: { status } },
        {
          provide: ClusterStore,
          useValue: { loaded: Promise.resolve(), clusters: () => list, find: () => list[0] },
        },
      ],
    });
    return TestBed.inject(StatusStore);
  };

  it('goes on asking the others while one cluster does not answer', async () => {
    const asked: string[] = [];
    const store = setup(
      (c) => {
        asked.push(c.id);
        return c.id === 'a' ? new Promise(() => undefined) : Promise.resolve({ light: 'green' });
      },
      ['a', 'b'],
    );
    void store.refreshAll();
    await new Promise((resolve) => setTimeout(resolve, 0));
    void store.refreshAll();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toEqual(['a', 'b', 'b']);
    expect(store.states()['b']).toMatchObject({ snapshot: { light: 'green' }, loading: false });
  });

  it('never lets an older answer replace a newer one, nor bring back a removed cluster', async () => {
    const answers: ((snapshot: unknown) => void)[] = [];
    const store = setup(() => new Promise((resolve) => answers.push(resolve)));
    const poll = store.refresh(cluster('a'));
    const forced = store.refresh(cluster('a'), true);
    answers[1]!({ light: 'red' });
    await forced;
    answers[0]!({ light: 'green' });
    await poll;
    expect(store.states()['a']).toMatchObject({ snapshot: { light: 'red' }, loading: false });

    const late = store.refresh(cluster('a'));
    store.forget('a');
    answers[2]!({ light: 'green' });
    await late;
    expect(store.states()['a']).toBeUndefined();
  });

  it('polls on while the page that entered watches, though the one before it left later', () => {
    vi.useFakeTimers();
    const store = setup(async () => ({ light: 'green' }));
    const round = vi.spyOn(store, 'refreshAll');
    const [list, page] = [{}, {}];
    store.start(list);
    store.start(page);
    store.stop(list);
    round.mockClear();
    vi.advanceTimersByTime(60_000);
    expect(round).toHaveBeenCalledTimes(2);
    store.stop(page);
    vi.advanceTimersByTime(60_000);
    expect(round).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
