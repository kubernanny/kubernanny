import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular/standalone';
import { describe, expect, it, vi } from 'vitest';

import { ClusterFormPage } from './cluster-form/cluster-form.page';
import { ClusterConfig } from './core/agent.model';
import { AgentClient } from './core/agent-client.service';
import { ClusterStore } from './core/cluster-store.service';
import { PushRegistration } from './core/push/push-registration.service';
import { ScanPairing } from './core/scan/scan-pairing.service';
import { StatusStore } from './core/status-store.service';
import { ModulesSettingsPage } from './modules-settings/modules-settings.page';

const cluster: ClusterConfig = {
  id: 'c1',
  name: 'home',
  url: 'http://10.0.0.5',
  agentKey: 'k',
  deviceKey: 'd',
  deviceId: 'x',
  relayUrl: 'https://relay.example',
};

function setup(client: Partial<Record<keyof AgentClient, unknown>>) {
  const update = vi.fn(async (_id: string, change: Partial<ClusterConfig>) => ({
    ...cluster,
    ...change,
  }));
  TestBed.configureTestingModule({
    providers: [
      { provide: AgentClient, useValue: client },
      {
        provide: ClusterStore,
        useValue: {
          loaded: Promise.resolve(),
          clusters: signal([cluster]),
          find: () => cluster,
          update,
        },
      },
      { provide: StatusStore, useValue: { refresh: vi.fn(), states: signal({}) } },
      { provide: ToastController, useValue: { create: async () => ({ present: vi.fn() }) } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: PushRegistration, useValue: {} },
      { provide: ScanPairing, useValue: { available: signal(false) } },
    ],
  });
  return update;
}

describe('a setting the agent did not take', () => {
  it('springs the switch back', async () => {
    setup({
      settings: async () => ({ modules: [], actions: [], notifications: 'off' }),
      changeSettings: () => Promise.reject(new Error('unreachable')),
    });
    TestBed.overrideComponent(ModulesSettingsPage, { set: { imports: [], template: '' } });
    const fixture = TestBed.createComponent(ModulesSettingsPage);
    fixture.componentRef.setInput('id', 'c1');
    await fixture.componentInstance.ngOnInit();
    const row = fixture.componentInstance
      .sections()!
      .flatMap((s) => s.rows)
      .find((r) => r.key === 'n')!;
    const control = { checked: true };
    await fixture.componentInstance.toggle(row, true, control);
    expect(control.checked).toBe(false);
    expect(fixture.componentInstance.saving()).toBe(false);
  });
});

describe('a changed address', () => {
  const save = async (url: string) => {
    const asked: ClusterConfig[] = [];
    const update = setup({
      status: async (c: ClusterConfig) => {
        asked.push(c);
        return { cluster: 'home' };
      },
      info: () => new Promise(() => undefined),
    });
    TestBed.overrideComponent(ClusterFormPage, { set: { imports: [], template: '' } });
    const fixture = TestBed.createComponent(ClusterFormPage);
    fixture.componentRef.setInput('id', 'c1');
    await fixture.componentInstance.ngOnInit();
    fixture.componentInstance.url.set(url);
    fixture.componentInstance.name.set('new');
    await fixture.componentInstance.save();
    expect(update).toHaveBeenCalledWith('c1', { url, name: 'new' });
    return asked[0]!;
  };

  it('has to answer itself, the relay does not vouch for it', async () => {
    expect(await save('http://10.0.0.6')).toMatchObject({
      url: 'http://10.0.0.6',
      relayUrl: undefined,
    });
  });

  it('is not asked for when only the name changes: that also works through the relay', async () => {
    expect(await save(cluster.url)).toEqual(cluster);
  });
});
