import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { PanelSeries } from '../../core/agent.model';
import { LanguageService } from '../../i18n/language.service';
import { formatMetric, pointTime } from './dashboard-format';
import { H, seriesGeometry, W } from './series-geometry';

/** Colours there are; a further series is grey and told apart by tapping its name. */
const COLORS = 8;
/** Names shown before "show all". */
const LEGEND = 6;

/**
 * Several series over time on one scale, with the names and values below:
 * the last ones, or those under the finger. A tap on a name brings that
 * series forward. Numbers sit in the legend rather than in a box over the
 * chart, which on a phone would hide what it describes.
 */
@Component({
  selector: 'app-series-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective],
  template: `
    <ng-container *transloco="let t">
      @if (geometry(); as g) {
        <div
          class="plot"
          (pointermove)="track($event)"
          (pointerdown)="track($event)"
          (pointerleave)="hover.set(null)"
        >
          <span class="scale">{{ max() }}</span>
          <svg
            [attr.viewBox]="viewBox"
            preserveAspectRatio="none"
            role="img"
            [attr.aria-label]="label()"
          >
            <line class="grid" x1="0" y1="6" [attr.x2]="width" y2="6" />
            <line class="grid" x1="0" [attr.y1]="g.zero" [attr.x2]="width" [attr.y2]="g.zero" />
            @for (s of g.shapes; track $index) {
              <g [class]="color($index)" [class.faded]="focus() !== null && focus() !== $index">
                @if (s.area) {
                  <path class="area" [class.stacked]="stacked()" [attr.d]="s.area" />
                }
                <path class="line" [attr.d]="s.line" />
              </g>
            }
            @if (hover() !== null) {
              <line
                class="cross"
                [attr.x1]="g.xs[hover()!]"
                y1="0"
                [attr.x2]="g.xs[hover()!]"
                [attr.y2]="height"
              />
            }
          </svg>
        </div>
        <div class="axis">
          <span>{{ start() }}</span>
          @if (cursor(); as c) {
            <strong>{{ c }}</strong>
          }
          <span>{{ t('chart.now') }}</span>
        </div>
        <ul>
          @for (row of legend(); track row.index) {
            <li>
              <button
                type="button"
                [class]="color(row.index)"
                [class.faded]="focus() !== null && focus() !== row.index"
                [attr.aria-pressed]="focus() === row.index"
                (click)="focus.set(focus() === row.index ? null : row.index)"
              >
                <span class="key" aria-hidden="true"></span>
                <span class="name">{{ row.name }}</span>
                <span class="value">{{ row.value }}</span>
              </button>
            </li>
          }
        </ul>
        @if (series().length > preview) {
          <button
            type="button"
            class="more"
            [attr.aria-expanded]="expanded()"
            (click)="expanded.set(!expanded())"
          >
            {{
              expanded()
                ? t('dashboards.fewerSeries')
                : t('dashboards.allSeries', { count: series().length })
            }}
          </button>
        }
      } @else {
        <p class="empty">{{ t('dashboards.noData') }}</p>
      }
    </ng-container>
  `,
  styles: `
    :host {
      display: block;
    }
    .c0 {
      --c: var(--series-1);
    }
    .c1 {
      --c: var(--series-2);
    }
    .c2 {
      --c: var(--series-3);
    }
    .c3 {
      --c: var(--series-4);
    }
    .c4 {
      --c: var(--series-5);
    }
    .c5 {
      --c: var(--series-6);
    }
    .c6 {
      --c: var(--series-7);
    }
    .c7 {
      --c: var(--series-8);
    }
    .rest {
      --c: var(--mute);
    }
    .plot {
      position: relative;
      touch-action: pan-y;
      cursor: crosshair;
    }
    svg {
      display: block;
      width: 100%;
      height: 140px;
      overflow: visible;
    }
    .scale {
      position: absolute;
      top: 0.6rem;
      left: 0;
      color: var(--mute);
      font-size: 0.75rem;
      pointer-events: none;
    }
    .grid {
      stroke: var(--line);
      vector-effect: non-scaling-stroke;
    }
    .line {
      fill: none;
      stroke: var(--c);
      stroke-width: 2;
      stroke-linejoin: round;
      stroke-linecap: round;
      vector-effect: non-scaling-stroke;
    }
    .area {
      fill: var(--c);
      opacity: 0.14;
    }
    .area.stacked {
      opacity: 0.4;
    }
    .faded {
      opacity: 0.25;
    }
    .cross {
      stroke: var(--mute);
      stroke-dasharray: 3 3;
      vector-effect: non-scaling-stroke;
    }
    .axis {
      display: flex;
      justify-content: space-between;
      color: var(--mute);
      font-size: 0.75rem;
      margin: 0.3rem 0 0.5rem;
    }
    .axis strong {
      color: var(--ink);
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li button {
      width: 100%;
      display: flex;
      align-items: baseline;
      gap: 0.5rem;
      padding: 0.25rem 0;
      border: 0;
      background: none;
      color: var(--ink-2);
      font: inherit;
      font-size: 0.8125rem;
      text-align: left;
      cursor: pointer;
    }
    .key {
      flex: none;
      width: 0.75rem;
      height: 0.2rem;
      border-radius: 2px;
      background: var(--c);
      align-self: center;
    }
    .name {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .value {
      color: var(--ink);
      font-weight: 600;
      white-space: nowrap;
    }
    .more {
      padding: 0.35rem 0;
      border: 0;
      background: none;
      color: var(--accent);
      font: inherit;
      font-size: 0.8125rem;
      font-weight: 600;
      cursor: pointer;
    }
    .empty {
      color: var(--mute);
      font-size: 0.875rem;
      margin: 0.5rem 0;
    }
  `,
})
export class SeriesChart {
  readonly title = input.required<string>();
  readonly series = input.required<PanelSeries[]>();
  readonly stacked = input(false);
  readonly minutes = input.required<number>();

  readonly viewBox = `0 0 ${W} ${H}`;
  readonly width = W;
  readonly height = H;
  readonly preview = LEGEND;
  /** Index into the geometry's times. */
  readonly hover = signal<number | null>(null);
  readonly focus = signal<number | null>(null);
  readonly expanded = signal(false);
  private readonly language = inject(LanguageService);

  readonly geometry = computed(() => seriesGeometry(this.series(), this.stacked()));
  readonly max = computed(() =>
    formatMetric(this.geometry()?.max ?? null, this.series()[0] ?? {}, this.language.lang()),
  );
  readonly start = computed(() => {
    const first = this.geometry()?.times[0];
    return first === undefined ? '' : pointTime(first, this.minutes(), this.language.lang());
  });
  readonly cursor = computed(() => {
    const at = this.geometry()?.times[this.hover() ?? -1];
    return at === undefined ? null : pointTime(at, this.minutes(), this.language.lang());
  });
  readonly legend = computed(() => {
    const values = this.geometry()?.values ?? [];
    const hover = this.hover();
    const rows = this.series().map((s, index) => {
      const row = values[index] ?? [];
      const value = hover === null ? row.filter((v) => v !== null).at(-1) : row[hover];
      return {
        index,
        name: s.name || this.title(),
        value: formatMetric(value ?? null, s, this.language.lang()),
      };
    });
    return this.expanded() ? rows : rows.slice(0, LEGEND);
  });
  readonly label = computed(
    () =>
      `${this.title()}: ${this.legend()
        .map((r) => `${r.name} ${r.value}`)
        .join(', ')}`,
  );

  color(index: number): string {
    return index < COLORS ? `c${index}` : 'rest';
  }

  track(event: PointerEvent): void {
    const g = this.geometry();
    if (!g) {
      return;
    }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * W;
    let best = 0;
    for (let i = 1; i < g.xs.length; i++) {
      if (Math.abs(g.xs[i]! - x) < Math.abs(g.xs[best]! - x)) {
        best = i;
      }
    }
    this.hover.set(best);
  }
}
