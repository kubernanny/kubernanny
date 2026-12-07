import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { IonIcon, IonSearchbar, IonSpinner, ModalController } from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import { ClusterConfig, DashboardItem } from '../../core/agent.model';
import { AgentClient, describeError } from '../../core/agent-client.service';
import { LanguageService } from '../../i18n/language.service';
import { DashboardModal } from '../dashboards/dashboard-modal';
import { loadPinned, savePinned } from '../dashboards/pinned-dashboards';

/** Grafana's dashboards: search, the pinned ones first. */
@Component({
  selector: 'app-dashboards-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, IonIcon, IonSearchbar, IonSpinner],
  template: `
    <ng-container *transloco="let t">
      <ion-searchbar
        [placeholder]="t('dashboards.search')"
        [debounce]="300"
        [value]="query()"
        (ionInput)="query.set(($event.detail.value ?? '').trim())"
      />
      @if (error(); as e) {
        <p class="error">{{ e }}</p>
      }
      @if (items()) {
        <ul>
          @for (d of sorted(); track d.uid) {
            <li>
              <button type="button" class="open" (click)="open(d)">
                <strong>{{ d.title }}</strong>
                @if (d.folder) {
                  <span class="muted">{{ d.folder }}</span>
                }
              </button>
              <button
                type="button"
                class="pin"
                [class.on]="d.pinned"
                [attr.aria-pressed]="d.pinned"
                [attr.aria-label]="t('dashboards.pin', { title: d.title })"
                (click)="toggle(d.uid)"
              >
                <ion-icon [name]="d.pinned ? 'star' : 'star-outline'" aria-hidden="true" />
              </button>
            </li>
          } @empty {
            <li class="empty muted">{{ t('dashboards.none') }}</li>
          }
        </ul>
      } @else if (!error()) {
        <div class="page-spinner"><ion-spinner /></div>
      }
    </ng-container>
  `,
  styles: `
    ion-searchbar {
      padding: 0;
      margin-bottom: 1rem;
      --background: var(--surface);
      --color: var(--ink);
      --placeholder-color: var(--mute);
      --placeholder-opacity: 1;
      --icon-color: var(--mute);
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      background: var(--surface);
      border-radius: var(--radius-l);
      overflow: hidden;
    }
    li {
      display: flex;
    }
    li + li {
      border-top: 1px solid var(--line);
    }
    button {
      border: 0;
      background: transparent;
      color: var(--ink);
      font: inherit;
      cursor: pointer;
    }
    button:hover {
      background: var(--raise);
    }
    .open {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: 0.1rem;
      padding: 0.8rem 0.9rem;
      text-align: left;
      overflow-wrap: anywhere;
    }
    .open .muted {
      font-size: 0.8125rem;
    }
    .pin {
      flex: none;
      width: 3rem;
      display: grid;
      place-items: center;
      color: var(--mute);
      font-size: 1.15rem;
    }
    .pin.on {
      color: var(--accent);
    }
    .empty {
      padding: 0.9rem;
    }
    .error {
      color: var(--crit);
    }
  `,
})
export class DashboardsTab {
  readonly cluster = input.required<ClusterConfig>();
  readonly grafana = input<string | undefined>(undefined);

  private readonly client = inject(AgentClient);
  private readonly modals = inject(ModalController);
  private readonly language = inject(LanguageService);
  readonly query = signal('');
  readonly items = signal<DashboardItem[] | null>(null);
  readonly error = signal<string | null>(null);
  private readonly pinned = signal<string[]>([]);
  readonly sorted = computed(() => {
    const pinned = new Set(this.pinned());
    const all = (this.items() ?? []).map((d) => ({ ...d, pinned: pinned.has(d.uid) }));
    return [...all.filter((d) => d.pinned), ...all.filter((d) => !d.pinned)];
  });
  private request = 0;

  constructor() {
    const id = computed(() => this.cluster().id);
    effect(() => {
      const cluster = id();
      void loadPinned(cluster).then((uids) => this.pinned.set(uids));
    });
    effect(() => {
      id();
      const query = this.query();
      untracked(() => void this.load(query));
    });
  }

  toggle(uid: string): void {
    const now = this.pinned();
    const next = now.includes(uid) ? now.filter((u) => u !== uid) : [...now, uid];
    this.pinned.set(next);
    void savePinned(this.cluster().id, next);
  }

  async open(d: DashboardItem): Promise<void> {
    const modal = await this.modals.create({
      component: DashboardModal,
      cssClass: 'dashboard',
      componentProps: {
        cluster: this.cluster(),
        uid: d.uid,
        title: d.title,
        grafana: this.grafana(),
      },
    });
    await modal.present();
  }

  private async load(query: string): Promise<void> {
    const request = ++this.request;
    try {
      const items = await this.client.dashboards(this.cluster(), query);
      if (request === this.request) {
        this.items.set(items);
        this.error.set(null);
      }
    } catch (err) {
      if (request === this.request) {
        this.error.set(describeError(err, this.language.translator()));
      }
    }
  }
}
