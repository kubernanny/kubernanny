import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import { ClusterConfig, DashboardPanel, PanelData } from '../../core/agent.model';
import { AgentClient, describeError } from '../../core/agent-client.service';
import { externalUrl } from '../../core/external-url';
import { TranslationKey } from '../../i18n/dictionary';
import { LanguageService } from '../../i18n/language.service';
import { LoadQueue, shownValue } from './dashboard-format';
import { SeriesChart } from './series-chart';

const REASON: Record<NonNullable<DashboardPanel['reason']>, TranslationKey> = {
  type: 'dashboards.unsupportedType',
  datasource: 'dashboards.unsupportedSource',
  transform: 'dashboards.unsupportedTransform',
};

/** One panel of a dashboard. Loads when it comes into view, and again when the range, a variable or the clock moves on. */
@Component({
  selector: 'app-panel-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, IonIcon, IonSpinner, SeriesChart],
  template: `
    <ng-container *transloco="let t">
      <div class="head">
        <h3>{{ panel().title }}</h3>
        @if (loading()) {
          <ion-spinner name="crescent" [attr.aria-label]="t('chart.loading')" />
        }
      </div>
      @if (panel().kind === 'text') {
        <p class="text">{{ panel().text }}</p>
      } @else if (panel().kind === 'unsupported') {
        <p class="note">{{ t(reason()) }}</p>
        @if (link(); as url) {
          <a [href]="url" target="_blank" rel="noopener noreferrer">
            {{ t('logs.inGrafana') }} <ion-icon name="open-outline" aria-hidden="true" />
          </a>
        }
      } @else {
        @if (error() ?? data()?.error; as e) {
          <p class="error">{{ e }}</p>
        }
        @if (data(); as d) {
          @if (d.series; as series) {
            <app-series-chart
              [title]="panel().title"
              [series]="series"
              [stacked]="d.stacked ?? false"
              [minutes]="minutes()"
            />
          }
          @if (values(); as v) {
            @if (v.length === 1) {
              <p [class]="'single display tone-' + v[0]!.tone">
                @if (v[0]!.tone !== 'none') {
                  <span class="dot" aria-hidden="true"></span>
                }
                {{ v[0]!.text }}
              </p>
            } @else {
              <ul class="bars">
                @for (row of v; track $index) {
                  <li [class]="'tone-' + row.tone">
                    <span class="name">{{ row.name }}</span>
                    <strong>{{ row.text }}</strong>
                    <span class="track" aria-hidden="true"
                      ><span [style.width.%]="row.percent"></span
                    ></span>
                  </li>
                } @empty {
                  <li class="note">{{ t('dashboards.noData') }}</li>
                }
              </ul>
            }
          }
          @if (table(); as tb) {
            @if (tb.rows.length > 0) {
              <div class="scroll" tabindex="0" role="region" [attr.aria-label]="panel().title">
                <table>
                  <thead>
                    <tr>
                      @for (c of tb.columns; track $index) {
                        <th [class.number]="c.number">{{ c.name }}</th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of tb.rows; track $index) {
                      <tr>
                        @for (cell of row; track $index) {
                          <td [class.number]="tb.columns[$index]!.number">{{ cell }}</td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="note">{{ t('dashboards.noData') }}</p>
            }
          }
          @if (d.more > 0) {
            <p class="note">{{ t('dashboards.leftOut', { count: d.more }) }}</p>
          }
        } @else if (!error()) {
          <div class="placeholder" aria-hidden="true"></div>
        }
      }
    </ng-container>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      padding: 0.9rem;
      background: var(--surface);
      border-radius: var(--radius-m);
    }
    .head {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      min-height: 1.5rem;
      margin-bottom: 0.4rem;
    }
    h3 {
      margin: 0;
      color: var(--mute);
      font-family: var(--font-body);
      font-size: 0.875rem;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    ion-spinner {
      flex: none;
      width: 1rem;
      height: 1rem;
    }
    .placeholder {
      height: 5rem;
    }
    .text,
    .note,
    .error {
      margin: 0.25rem 0;
      font-size: 0.875rem;
      overflow-wrap: anywhere;
    }
    .note {
      color: var(--mute);
    }
    .error {
      color: var(--crit);
    }
    a {
      color: var(--accent);
      font-size: 0.875rem;
      font-weight: 600;
      text-decoration: none;
    }
    .single {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      margin: 0.25rem 0;
      font-size: 1.75rem;
      font-weight: 650;
      overflow-wrap: anywhere;
    }
    .dot {
      flex: none;
      width: 0.65rem;
      height: 0.65rem;
      border-radius: 50%;
      background: var(--tone);
      box-shadow: 0 0 0 4px var(--tone-soft);
    }
    .bars {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.6rem;
    }
    .bars li:not(.note) {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.25rem 0.75rem;
      font-size: 0.875rem;
    }
    .name {
      color: var(--ink-2);
      overflow-wrap: anywhere;
    }
    .track {
      grid-column: 1 / -1;
      height: 0.4rem;
      border-radius: 0.2rem;
      background: var(--raise);
      overflow: hidden;
    }
    .track span {
      display: block;
      height: 100%;
      border-radius: 0.2rem;
      background: var(--tone, var(--chart));
    }
    .scroll {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.8125rem;
    }
    th,
    td {
      padding: 0.4rem 0.75rem 0.4rem 0;
      text-align: left;
      white-space: nowrap;
    }
    th {
      color: var(--mute);
      font-weight: 600;
    }
    tbody tr {
      border-top: 1px solid var(--line);
    }
    .number {
      text-align: right;
    }
    td:last-child,
    th:last-child {
      padding-right: 0;
    }
  `,
})
export class PanelCard {
  readonly cluster = input.required<ClusterConfig>();
  readonly uid = input.required<string>();
  readonly panel = input.required<DashboardPanel>();
  readonly minutes = input.required<number>();
  readonly vars = input.required<Record<string, string>>();
  /** Counts up to load again with everything else unchanged. */
  readonly tick = input.required<number>();
  readonly queue = input.required<LoadQueue>();
  readonly grafana = input<string | null>(null);

  private readonly client = inject(AgentClient);
  private readonly language = inject(LanguageService);
  readonly data = signal<PanelData | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(false);
  private readonly visible = signal(typeof IntersectionObserver === 'undefined');
  private loaded = '';

  readonly link = computed(() => externalUrl(this.grafana()));
  readonly reason = computed(() => REASON[this.panel().reason ?? 'type']);
  readonly values = computed(() => {
    const d = this.data();
    if (!d?.values) {
      return null;
    }
    const largest = Math.max(...d.values.map((v) => v.value ?? 0), 0);
    return d.values.map((v) => {
      const min = v.min ?? 0;
      const share = ((v.value ?? min) - min) / ((v.max ?? largest) - min || 1);
      return {
        name: v.name,
        text: shownValue(v.value, v, d.mappings, this.language.lang()),
        tone: v.tone ?? 'none',
        percent: Math.min(1, Math.max(0, share)) * 100,
      };
    });
  });
  readonly table = computed(() => {
    const d = this.data();
    const table = d?.table;
    if (!d || !table) {
      return null;
    }
    return {
      columns: table.columns.map((c, i) => ({
        name: c.name,
        number: table.rows.some((r) => typeof r[i] === 'number'),
      })),
      rows: table.rows.map((r) =>
        r.map((v, i) => shownValue(v, table.columns[i]!, d.mappings, this.language.lang())),
      ),
    };
  });

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    if (!this.visible()) {
      const observer = new IntersectionObserver(
        (entries) => this.visible.set(entries.at(-1)?.isIntersecting ?? false),
        { rootMargin: '200px' },
      );
      observer.observe(element);
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
    effect(() => {
      const kind = this.panel().kind;
      const key = JSON.stringify([this.minutes(), this.vars(), this.tick(), this.language.lang()]);
      if (this.visible() && kind !== 'text' && kind !== 'unsupported' && key !== this.loaded) {
        this.loaded = key;
        untracked(() => void this.load(key));
      }
    });
  }

  private async load(key: string): Promise<void> {
    this.loading.set(true);
    try {
      const data = await this.queue().run(async () =>
        // Overtaken while it waited (another range was chosen): not worth a call.
        key === this.loaded
          ? this.client.dashboardPanel(
              this.cluster(),
              this.uid(),
              this.panel().id,
              this.minutes(),
              this.vars(),
            )
          : null,
      );
      if (data && key === this.loaded) {
        this.data.set(data);
        this.error.set(null);
      }
    } catch (err) {
      if (key === this.loaded) {
        this.error.set(describeError(err, this.language.translator()));
      }
    } finally {
      if (key === this.loaded) {
        this.loading.set(false);
      }
    }
  }
}
