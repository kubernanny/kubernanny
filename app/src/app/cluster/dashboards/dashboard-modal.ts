import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import {
  ClusterConfig,
  DashboardPanel,
  DashboardVariable,
  DashboardView,
} from '../../core/agent.model';
import { AgentClient, describeError } from '../../core/agent-client.service';
import { externalUrl } from '../../core/external-url';
import { TranslationKey } from '../../i18n/dictionary';
import { LanguageService } from '../../i18n/language.service';
import { ALL, grafanaUrl, LoadQueue } from './dashboard-format';
import { PanelCard } from './panel-card';

export const DASHBOARD_RANGES: readonly { minutes: number; label: TranslationKey }[] = [
  { minutes: 60, label: 'dashboards.range60' },
  { minutes: 360, label: 'dashboards.range360' },
  { minutes: 1440, label: 'dashboards.range1440' },
  { minutes: 10_080, label: 'dashboards.range10080' },
];
const REFRESH_MS = 60_000;

/** Panels under their row's title, in the dashboard's order. */
export function panelRows(panels: DashboardPanel[]): { title: string; panels: DashboardPanel[] }[] {
  const rows: { title: string; panels: DashboardPanel[] }[] = [];
  for (const p of panels) {
    const title = p.row ?? '';
    if (rows.at(-1)?.title !== title) {
      rows.push({ title, panels: [] });
    }
    rows.at(-1)!.panels.push(p);
  }
  return rows;
}

/** One Grafana dashboard: its range and variables on top, its panels below, drawn by the app. */
@Component({
  selector: 'app-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonIcon,
    IonSpinner,
    IonSegment,
    IonSegmentButton,
    IonSelect,
    IonSelectOption,
    PanelCard,
  ],
  template: `
    <ng-container *transloco="let t">
      <ion-header>
        <ion-toolbar>
          <ion-title>{{ view()?.title ?? title }}</ion-title>
          <ion-buttons slot="end">
            @if (link(); as url) {
              <ion-button
                [href]="url"
                target="_blank"
                rel="noopener noreferrer"
                [attr.aria-label]="t('logs.inGrafana')"
                [title]="t('logs.inGrafana')"
              >
                <ion-icon slot="icon-only" name="open-outline" />
              </ion-button>
            }
            <ion-button (click)="close()">{{ t('common.close') }}</ion-button>
          </ion-buttons>
        </ion-toolbar>
      </ion-header>
      <ion-content class="ion-padding">
        @if (view(); as v) {
          <ion-segment [value]="minutes()" (ionChange)="setRange($event.detail.value)">
            @for (r of ranges; track r.minutes) {
              <ion-segment-button [value]="r.minutes">{{ t(r.label) }}</ion-segment-button>
            }
          </ion-segment>
          @if (v.variables.length > 0) {
            <div class="variables">
              @for (variable of v.variables; track variable.name) {
                <ion-select
                  [label]="variable.label"
                  labelPlacement="stacked"
                  interface="alert"
                  [value]="variable.current.length === 1 ? variable.current[0] : null"
                  [placeholder]="names(variable)"
                  [cancelText]="t('common.cancel')"
                  (ionChange)="setVariable(variable.name, $event.detail.value)"
                >
                  @if (variable.all) {
                    <ion-select-option [value]="all">{{ t('dashboards.all') }}</ion-select-option>
                  }
                  @for (o of variable.options; track o.value) {
                    <ion-select-option [value]="o.value">{{ o.text }}</ion-select-option>
                  }
                </ion-select>
              }
            </div>
          }
        }
        @if (error(); as e) {
          <p class="error">{{ e }}</p>
        }
        @for (row of rows(); track $index) {
          @if (row.title) {
            <h2>{{ row.title }}</h2>
          }
          <div class="grid">
            @for (p of row.panels; track p.id) {
              <app-panel-card
                [class.small]="p.kind === 'values' && p.width <= 10"
                [style.--columns]="p.width"
                [cluster]="cluster"
                [uid]="uid"
                [panel]="p"
                [minutes]="minutes()"
                [vars]="vars()"
                [tick]="tick()"
                [queue]="queue"
                [grafana]="panelLink(p.id)"
              />
            }
          </div>
        } @empty {
          @if (view()) {
            <p class="muted">{{ t('dashboards.noPanels') }}</p>
          } @else if (!error()) {
            <div class="page-spinner"><ion-spinner /></div>
          }
        }
      </ion-content>
    </ng-container>
  `,
  styles: `
    .variables {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
      gap: 0.5rem 1rem;
      margin-top: 0.5rem;
    }
    h2 {
      margin: 1.5rem 0 0.6rem;
      font-size: 1.1rem;
      font-weight: 650;
      overflow-wrap: anywhere;
    }
    .error {
      color: var(--crit);
    }
    ion-content {
      container-type: inline-size;
    }
    /* Grafana's 24 columns where there is room; on a phone one panel per line, small figures two. */
    .grid {
      display: grid;
      grid-template-columns: repeat(24, minmax(0, 1fr));
      grid-auto-flow: dense;
      gap: 0.75rem;
      margin-top: 0.75rem;
    }
    app-panel-card {
      grid-column: span 24;
    }
    app-panel-card.small {
      grid-column: span 12;
    }
    @container (min-width: 44rem) {
      .grid {
        grid-auto-flow: row;
      }
      app-panel-card,
      app-panel-card.small {
        grid-column: span var(--columns);
      }
    }
  `,
})
export class DashboardModal implements OnInit {
  // Plain fields, not input(): ModalController assigns componentProps as properties.
  cluster!: ClusterConfig;
  uid = '';
  title = '';
  grafana: string | undefined;

  private readonly client = inject(AgentClient);
  private readonly modals = inject(ModalController);
  private readonly language = inject(LanguageService);
  readonly ranges = DASHBOARD_RANGES;
  readonly all = ALL;
  readonly queue = new LoadQueue(4);
  readonly view = signal<DashboardView | null>(null);
  readonly error = signal<string | null>(null);
  readonly minutes = signal(0);
  /** Variables changed from what the dashboard has stored. */
  readonly vars = signal<Record<string, string>>({});
  readonly tick = signal(0);
  readonly rows = computed(() => panelRows(this.view()?.panels ?? []));
  readonly link = computed(() => externalUrl(this.grafanaLink()));
  private request = 0;

  constructor() {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        this.tick.update((n) => n + 1);
      }
    }, REFRESH_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  ngOnInit(): Promise<void> {
    return this.load(undefined, {});
  }

  setRange(value: unknown): void {
    const minutes = Number(value);
    if (minutes && minutes !== this.minutes()) {
      void this.load(minutes, this.vars());
    }
  }

  setVariable(name: string, value: unknown): void {
    if (typeof value === 'string' && this.currentOf(name) !== value) {
      void this.load(this.minutes(), { ...this.vars(), [name]: value });
    }
  }

  names(v: DashboardVariable): string {
    return v.current.map((c) => v.options.find((o) => o.value === c)?.text ?? c).join(', ');
  }

  panelLink(id: number): string | null {
    return this.grafanaLink(id);
  }

  close(): Promise<boolean> {
    return this.modals.dismiss();
  }

  private grafanaLink(panel?: number): string | null {
    return grafanaUrl(this.grafana, this.uid, this.minutes(), this.view()?.variables ?? [], panel);
  }

  private currentOf(name: string): string | null {
    const current = this.view()?.variables.find((v) => v.name === name)?.current ?? [];
    return current.length === 1 ? current[0]! : null;
  }

  /** Other variables may depend on the range or on the one that changed, so the agent works them out again. */
  private async load(minutes: number | undefined, vars: Record<string, string>): Promise<void> {
    const request = ++this.request;
    if (minutes) {
      this.minutes.set(minutes);
    }
    this.vars.set(vars);
    try {
      const view = await this.client.dashboardView(this.cluster, this.uid, minutes, vars);
      if (request === this.request) {
        this.minutes.set(view.minutes);
        this.view.set(view);
        this.error.set(null);
      }
    } catch (err) {
      if (request === this.request) {
        this.error.set(describeError(err, this.language.translator()));
      }
    }
  }
}
