import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSegment,
  IonSegmentButton,
  IonToolbar,
  ModalController,
  RefresherCustomEvent,
  ToastController,
} from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import { DashboardFeatures } from '../core/agent.model';
import { AgentClient } from '../core/agent-client.service';
import { ClusterDataStore } from '../core/cluster-data.store';
import { ClusterStore } from '../core/cluster-store.service';
import { shareText } from '../core/share';
import { StatusStore } from '../core/status-store.service';
import { LanguageService } from '../i18n/language.service';
import { NannyEye } from '../ui/nanny-eye';
import { buildClusterView, issueCards } from './cluster-view';
import { countdownView } from './countdown';
import { historyView } from './history-view';
import { ModuleSheet } from './module-sheet';
import { PendingSyncCard } from './pending-sync-card';
import { PendingSyncSheet } from './pending-sync-sheet';
import { ResourceRail } from './resource-rail';
import { statusReport } from './status-report';
import { BackupsTab } from './tabs/backups.tab';
import { DashboardsTab } from './tabs/dashboards.tab';
import { EventsTab } from './tabs/events.tab';
import { NetworkTab } from './tabs/network.tab';
import { NodesTab } from './tabs/nodes.tab';
import { OverviewTab } from './tabs/overview.tab';
import { ServicesTab } from './tabs/services.tab';
import { StorageTab } from './tabs/storage.tab';
import { WorkloadsTab } from './tabs/workloads.tab';

export type Tab =
  | 'lage'
  | 'dienste'
  | 'dashboards'
  | 'nodes'
  | 'workloads'
  | 'speicher'
  | 'backups'
  | 'netzwerk'
  | 'ereignisse';

const NEEDS: Record<Tab, Parameters<ClusterDataStore['need']>> = {
  lage: ['history', 'incidents'],
  dienste: [],
  dashboards: [],
  nodes: ['nodes', 'history'],
  workloads: ['workloads'],
  speicher: ['storage'],
  backups: ['backups'],
  netzwerk: ['network'],
  ereignisse: ['events'],
};

@Component({
  selector: 'app-cluster',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ClusterDataStore],
  imports: [
    TranslocoDirective,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonSegment,
    IonSegmentButton,
    NannyEye,
    ResourceRail,
    PendingSyncCard,
    OverviewTab,
    ServicesTab,
    NodesTab,
    WorkloadsTab,
    StorageTab,
    NetworkTab,
    EventsTab,
    BackupsTab,
    DashboardsTab,
  ],
  templateUrl: './cluster.page.html',
  styleUrl: './cluster.page.scss',
})
export class ClusterPage {
  /** Route parameter. */
  readonly id = input.required<string>();

  private readonly clusters = inject(ClusterStore);
  private readonly status = inject(StatusStore);
  private readonly modals = inject(ModalController);
  private readonly toasts = inject(ToastController);
  private readonly router = inject(Router);
  readonly data = inject(ClusterDataStore);
  private readonly language = inject(LanguageService);

  readonly now = signal(new Date());
  /** The countdown's clock: one timer, every second (every 5 s with reduced motion), stopped while the page is hidden. */
  readonly clock = signal(Date.now());
  private readonly reducedMotion =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  readonly countdown = computed(() => {
    const state = this.state();
    if (!state?.snapshot || state.error || state.snapshot.failingSince) {
      return null;
    }
    return countdownView(
      state.snapshot,
      this.clock(),
      this.language.translator(),
      this.reducedMotion ? 5000 : 1000,
    );
  });
  readonly tab = signal<Tab>('lage');
  readonly cluster = computed(
    () => this.clusters.clusters().find((c) => c.id === this.id()) ?? null,
  );
  readonly multiple = computed(() => this.clusters.clusters().length > 1);
  private readonly client = inject(AgentClient);
  /** The last call went through the relay: said small in the header, the data is just as private (docs/RELAY.md). */
  readonly viaRelay = computed(() => {
    const c = this.cluster();
    return c ? this.client.paths()[c.agentKey] === 'relay' : false;
  });
  private readonly state = computed(() => this.status.states()[this.id()] ?? null);
  readonly loading = computed(() => this.state()?.loading ?? false);
  readonly view = computed(() =>
    buildClusterView(
      this.state()?.snapshot ?? null,
      this.state()?.error ?? null,
      this.now(),
      this.language.translator(),
    ),
  );
  readonly stateLabel = computed(() =>
    this.language.translator().t('cluster.stateLabel', { headline: this.view().headline }),
  );
  readonly incidents = computed(() => {
    const value = this.data.incidents().value;
    return value
      ? historyView(
          value,
          this.state()?.snapshot?.modules ?? [],
          this.now(),
          this.language.translator(),
        )
      : null;
  });
  /** Backups that need attention, once the tab has loaded them. */
  private readonly backupBadge = computed(
    () => this.data.backups().value?.rows.filter((r) => r.state !== 'ok').length || null,
  );
  /** Something to report: the agent answered at least once. */
  readonly canShare = computed(() => Boolean(this.state()?.snapshot));
  readonly dashboards = signal<DashboardFeatures | null>(null);
  readonly tabs = computed(() => {
    const v = this.view();
    const tr = this.language.translator();
    return [
      { id: 'lage' as Tab, label: tr.t('cluster.tabs.overview'), badge: v.issues.length || null },
      {
        id: 'dienste' as Tab,
        label: tr.t('cluster.tabs.services'),
        badge: v.attention.length || null,
      },
      { id: 'nodes' as Tab, label: tr.t('cluster.tabs.nodes'), badge: null },
      { id: 'workloads' as Tab, label: tr.t('cluster.tabs.workloads'), badge: null },
      { id: 'speicher' as Tab, label: tr.t('cluster.tabs.storage'), badge: null },
      { id: 'backups' as Tab, label: tr.t('cluster.tabs.backups'), badge: this.backupBadge() },
      { id: 'netzwerk' as Tab, label: tr.t('cluster.tabs.network'), badge: null },
      { id: 'ereignisse' as Tab, label: tr.t('cluster.tabs.events'), badge: null },
      // Only with an agent that shows them (Helm dashboards.enabled).
      ...(this.dashboards()?.enabled
        ? [{ id: 'dashboards' as Tab, label: tr.t('cluster.tabs.dashboards'), badge: null }]
        : []),
    ];
  });

  constructor() {
    const tick = setInterval(() => this.now.set(new Date()), 20_000);
    let clock: ReturnType<typeof setInterval> | null = null;
    const runClock = () => {
      if (clock) {
        clearInterval(clock);
        clock = null;
      }
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        this.clock.set(Date.now());
        clock = setInterval(() => this.clock.set(Date.now()), this.reducedMotion ? 5000 : 1000);
      }
    };
    runClock();
    const onVisibility = () => runClock();
    document.addEventListener('visibilitychange', onVisibility);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      if (clock) {
        clearInterval(clock);
      }
      document.removeEventListener('visibilitychange', onVisibility);
    });

    effect(() => {
      const cluster = this.cluster();
      if (cluster) {
        this.data.use(cluster);
        this.data.need(...NEEDS[this.tab()]);
      }
    });
    // Asked once the agent has answered (and again after an update of it), not while it cannot be reached.
    const agent = computed(() => {
      const version = this.state()?.snapshot?.agentVersion;
      return version ? `${this.id()} ${version}` : null;
    });
    effect(() => {
      const key = agent();
      const cluster = untracked(() => this.cluster());
      if (key && cluster) {
        void this.client.dashboardFeatures(cluster).then((features) => {
          if (key === agent()) {
            this.dashboards.set(features);
          }
        });
      }
    });
    // Every new status answer also refreshes the open detail views.
    let lastChecked: string | null = null;
    effect(() => {
      const checked = this.state()?.snapshot?.checkedAt ?? null;
      if (checked && lastChecked && checked !== lastChecked) {
        void this.data.reloadAll();
      }
      lastChecked = checked;
    });
  }

  ionViewWillEnter(): void {
    if (!this.cluster()) {
      void this.clusters.loaded.then(() => {
        if (!this.cluster()) {
          void this.router.navigateByUrl('/');
        }
      });
    }
    this.status.start(this);
  }

  ionViewDidLeave(): void {
    this.status.stop(this);
  }

  selectTab(value: unknown): void {
    this.tab.set(value as Tab);
  }

  async refresh(): Promise<void> {
    const cluster = this.cluster();
    if (cluster) {
      await this.status.refresh(cluster, true);
      this.now.set(new Date());
    }
  }

  async pullToRefresh(event: RefresherCustomEvent): Promise<void> {
    await this.refresh();
    await event.target.complete();
  }

  /** The state as plain text, through the system share sheet where there is one, else to the clipboard. */
  async share(): Promise<void> {
    const cluster = this.cluster();
    const state = this.state();
    if (!cluster || !state?.snapshot) {
      return;
    }
    const tr = this.language.translator();
    const text = statusReport(
      {
        name: cluster.name,
        view: this.view(),
        checkedAt: state.snapshot.checkedAt ?? null,
        agentVersion: state.snapshot.agentVersion,
        error: state.error,
      },
      tr,
    );
    const outcome = await shareText(text, tr.t('cluster.shareTitle', { cluster: cluster.name }));
    if (outcome !== 'shared') {
      const toast = await this.toasts.create({
        message: tr.t(outcome === 'copied' ? 'cluster.copiedReport' : 'cluster.shareFailed'),
        duration: 2500,
        position: 'bottom',
      });
      await toast.present();
    }
  }

  /** "Bereit zum Sync": the manual Argo CD apps with a change waiting. */
  async openPending(): Promise<void> {
    const modal = await this.modals.create({
      component: PendingSyncSheet,
      cssClass: 'sheet',
      breakpoints: [0, 0.6, 1],
      initialBreakpoint: 1,
      componentProps: {
        pending: this.view().pendingSyncs,
        cluster: this.cluster(),
        now: this.now(),
      },
    });
    await modal.present();
    const { data } = await modal.onDidDismiss<{ changed: boolean }>();
    if (data?.changed) {
      void this.refresh();
    }
  }

  async openModule(id: string): Promise<void> {
    const snapshot = this.state()?.snapshot;
    const module = snapshot?.modules.find((m) => m.id === id);
    if (!module || !snapshot) {
      return;
    }
    const related = snapshot.issues.filter((i) => module.issueIds.includes(i.id));
    const modal = await this.modals.create({
      component: ModuleSheet,
      cssClass: 'sheet',
      breakpoints: [0, 0.6, 1],
      initialBreakpoint: 1,
      componentProps: {
        module,
        cluster: this.cluster(),
        issueCards: issueCards(related, snapshot.modules, this.now(), this.language.translator()),
      },
    });
    await modal.present();
    const { data } = await modal.onDidDismiss<{ changed: boolean }>();
    if (data?.changed) {
      void this.refresh();
    }
  }
}
