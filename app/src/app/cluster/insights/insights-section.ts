import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import { ClusterConfig, NodeRisk, UpgradeCheck } from '../../core/agent.model';
import { AgentClient } from '../../core/agent-client.service';
import { LanguageService } from '../../i18n/language.service';
import { riskCards, upgradeView } from './resilience-view';

/**
 * Below the node cards: "Ready for Kubernetes 1.37?" and "If a node fails".
 * Both are what-ifs the agent works out from the inventory; they raise no
 * issue and stay away from older agents (nothing shown).
 */
@Component({
  selector: 'app-node-insights',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, IonIcon],
  template: `
    <ng-container *transloco="let t">
      @if (upgrade(); as u) {
        <section [class]="'card tone-' + u.tone">
          <header>
            <h2>{{ u.title }}</h2>
            <span [class]="'pill tone-' + u.tone">{{ u.verdict }}</span>
          </header>
          <ul class="checks">
            @for (i of u.items; track i.title) {
              <li [class]="'tone-' + i.tone">
                <ion-icon [name]="i.icon" aria-hidden="true" />
                <div>
                  <strong>{{ i.title }}</strong>
                  <p>{{ i.detail }}</p>
                  @if (i.names.length > 0) {
                    <p class="names">{{ i.names.join(', ') }}</p>
                  }
                </div>
              </li>
            }
          </ul>
        </section>
      }
      @if (risks().length > 0) {
        <section class="card">
          <header>
            <h2>{{ t('resilience.title') }}</h2>
          </header>
          <p class="muted intro">{{ t('resilience.intro') }}</p>
          <ul class="risks">
            @for (r of risks(); track r.node) {
              <li [class]="'tone-' + r.tone">
                <button
                  type="button"
                  class="row"
                  [attr.aria-expanded]="open() === r.node"
                  (click)="open.set(open() === r.node ? null : r.node)"
                >
                  <span class="name">
                    <strong>{{ r.node }}</strong>
                    <span class="muted">{{ r.summary }}</span>
                  </span>
                  <span [class]="'pill tone-' + r.tone">{{ r.verdict }}</span>
                </button>
                @if (open() === r.node) {
                  <div class="parts">
                    @for (p of r.parts; track p.title) {
                      <div class="part">
                        <h3>{{ p.title }}</h3>
                        @for (l of p.lines; track l.text) {
                          <p [class]="'line tone-' + l.tone">{{ l.text }}</p>
                        }
                      </div>
                    }
                  </div>
                }
              </li>
            }
          </ul>
        </section>
      }
    </ng-container>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 1rem;
      margin-top: 1rem;
    }
    .card {
      background: var(--surface);
      border-radius: var(--radius-l);
      padding: 1.1rem;
    }
    .card[class*='tone-'] {
      box-shadow: inset 0 3px 0 var(--tone);
    }
    header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 0.75rem;
    }
    h2 {
      margin: 0;
      font-size: 1.125rem;
      font-weight: 650;
    }
    .intro {
      margin: 0.4rem 0 0;
      font-size: 0.875rem;
    }
    ul {
      list-style: none;
      margin: 0.8rem 0 0;
      padding: 0;
    }
    .checks li > div {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .checks li {
      display: flex;
      gap: 0.65rem;
      padding: 0.55rem 0;
      border-top: 1px solid var(--line);
    }
    .checks ion-icon {
      flex: none;
      color: var(--tone);
      font-size: 1.15rem;
      margin-top: 0.1rem;
    }
    .checks strong {
      font-size: 0.9375rem;
      font-weight: 600;
    }
    .checks p {
      margin: 0.15rem 0 0;
      color: var(--ink-2);
      font-size: 0.8125rem;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    .checks p.names {
      color: var(--mute);
    }
    .risks li {
      border-top: 1px solid var(--line);
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      width: 100%;
      padding: 0.7rem 0;
      background: none;
      border: 0;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .name {
      display: grid;
      gap: 0.1rem;
      min-width: 0;
    }
    .name .muted {
      font-size: 0.8125rem;
    }
    .pill {
      flex: none;
    }
    .parts {
      padding: 0 0 0.6rem;
    }
    .part {
      padding: 0.5rem 0;
    }
    .part h3 {
      margin: 0 0 0.25rem;
      color: var(--mute);
      font-size: 0.75rem;
      font-weight: 650;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .line {
      margin: 0.1rem 0;
      font-size: 0.875rem;
      overflow-wrap: anywhere;
    }
    .line.tone-critical {
      color: var(--crit);
    }
    .line.tone-warning {
      color: var(--warn);
    }
    .line.tone-muted {
      color: var(--ink-2);
    }
  `,
})
export class NodeInsights {
  readonly cluster = input<ClusterConfig | null>(null);
  private readonly client = inject(AgentClient);
  private readonly language = inject(LanguageService);
  private readonly nodes = signal<NodeRisk[]>([]);
  private readonly check = signal<UpgradeCheck | null>(null);
  readonly open = signal<string | null>(null);
  readonly risks = computed(() => riskCards(this.nodes(), this.language.translator()));
  readonly upgrade = computed(() => {
    const c = this.check();
    return c ? upgradeView(c, this.language.translator()) : null;
  });

  constructor() {
    effect(() => {
      const cluster = this.cluster();
      if (!cluster) {
        return;
      }
      void this.client.resilience(cluster).then((r) => this.nodes.set(r?.nodes ?? []));
      void this.client.upgradeCheck(cluster).then((u) => this.check.set(u));
    });
  }
}
