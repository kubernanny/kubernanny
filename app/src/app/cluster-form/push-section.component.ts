import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { IonButton, IonIcon, ToastController } from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import { AgentPushView, ClusterConfig } from '../core/agent.model';
import { AgentClient, describeError } from '../core/agent-client.service';
import { LiveSync } from '../core/push/live-sync.service';
import { LiveMode, NativePushStatus, PushNative } from '../core/push/push-native';
import { PushRegistration } from '../core/push/push-registration.service';
import { pushTestResult } from '../core/push/push-test-result';
import { pushView } from '../core/push/push-view';
import { LanguageService } from '../i18n/language.service';
import { PushMarkerPickerComponent } from './push-marker-picker.component';

/**
 * "Push to this device": native push straight from the agent, sealed for
 * this device (docs/NOTIFICATIONS.md). Hidden unless this build can push
 * (the iOS or Android app with Firebase configured) and the agent answered;
 * locked when the deployment switched it off. The notification permission
 * is asked for only on the tap, never at start.
 *
 * Turning push on asks for nothing more. The authenticity marker
 * (core/push/push-marker.ts) is an optional setting under "Advanced", off
 * by default: while on, every push the phone opens starts with it, which is
 * how a notification someone else showed is told apart. On means this device
 * keeps a sign; turning it off forgets the sign, so the iOS extension and the
 * Android service show pushes without one.
 */
@Component({
  selector: 'app-push-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, IonButton, IonIcon, PushMarkerPickerComponent],
  template: `
    <ng-container *transloco="let t">
      @if (view().visible) {
        <section>
          <h2>{{ t('push.title') }}</h2>
          <p class="hint" [class.locked]="view().locked">{{ view().note }}</p>
          @if (view().deadman; as d) {
            <div class="deadman card">
              <label class="toggle">
                <input
                  type="checkbox"
                  [checked]="d.on"
                  [disabled]="!d.editable || busy()"
                  (change)="setDeadman(d.on ? false : d.grace, $any($event.target))"
                />
                <span>{{ t('push.deadmanTitle') }}</span>
              </label>
              @if (d.on && d.editable) {
                <span class="after" id="deadman-after">{{ t('push.deadmanAfter') }}</span>
                <div class="graces" role="radiogroup" aria-labelledby="deadman-after">
                  @for (g of d.graces; track g.minutes) {
                    <button
                      type="button"
                      role="radio"
                      [attr.aria-checked]="g.minutes === d.grace"
                      [class.chosen]="g.minutes === d.grace"
                      [disabled]="busy()"
                      (click)="setDeadman(g.minutes)"
                    >
                      {{ g.label }}
                    </button>
                  }
                </div>
              }
              <p class="hint">{{ d.note }}</p>
            </div>
          }
          @if (view().canTest && liveMode() !== null) {
            <div class="live card">
              <span class="after" id="live-label">{{ t('push.liveTitle') }}</span>
              <div class="graces" role="radiogroup" aria-labelledby="live-label">
                @for (m of liveModes; track m.mode) {
                  <button
                    type="button"
                    role="radio"
                    [attr.aria-checked]="m.mode === liveMode()"
                    [class.chosen]="m.mode === liveMode()"
                    [disabled]="busy()"
                    (click)="setLive(m.mode)"
                  >
                    {{ t(m.label) }}
                  </button>
                }
              </div>
              <p class="hint">{{ t('push.liveHint') }}</p>
            </div>
          }
          <div class="actions">
            @if (view().action) {
              <ion-button fill="outline" [disabled]="busy()" (click)="toggle()">{{
                view().actionLabel
              }}</ion-button>
            }
            @if (view().canTest) {
              <ion-button fill="outline" [disabled]="busy()" (click)="test()">{{
                t('push.test')
              }}</ion-button>
            }
          </div>
          @if (view().sign; as sign) {
            <details class="advanced" [open]="advancedOpen()" (toggle)="advancedToggled($event)">
              <summary>
                <ion-icon name="chevron-forward" aria-hidden="true" />{{ t('push.advanced') }}
              </summary>
              <div class="sign card">
                <label class="toggle sign-toggle">
                  <input
                    type="checkbox"
                    [checked]="sign.on || picking()"
                    [disabled]="busy()"
                    (change)="toggleSign(sign.on, $any($event.target))"
                  />
                  <span>{{ t('push.markerToggle') }}</span>
                </label>
                @if (picking()) {
                  <app-push-marker-picker
                    [current]="marker()"
                    [clusterName]="clusterName()"
                    (chosen)="markerChosen($event)"
                    (cancelled)="picking.set(false)"
                  />
                } @else {
                  <p class="hint">{{ sign.line }}</p>
                }
                @if (sign.on && !picking()) {
                  <ion-button fill="outline" [disabled]="busy()" (click)="picking.set(true)">{{
                    t('push.markerChange')
                  }}</ion-button>
                }
                <details class="why">
                  <summary>
                    <ion-icon name="chevron-forward" aria-hidden="true" />{{ t('push.markerWhy') }}
                  </summary>
                  <p class="hint">{{ t('push.markerWhyForge') }}</p>
                  <p class="hint">{{ t('push.markerWhySealed') }}</p>
                  <p class="hint">{{ t('push.markerWhySign') }}</p>
                  <p class="hint">{{ t('push.markerWhyNotNeeded') }}</p>
                </details>
              </div>
            </details>
          }
        </section>
      }
    </ng-container>
  `,
  styleUrl: './form-section.css',
  styles: `
    :host {
      display: block;
    }
    .locked::before {
      content: '🔒 ';
    }
    /* details cannot be a grid container on older WebViews: margins space its content. */
    .advanced {
      padding-top: 0.5rem;
      border-top: 1px solid var(--line);
    }
    .advanced > .sign,
    .why > p {
      margin-top: 0.5rem;
    }
    .advanced > summary {
      color: var(--mute);
    }
    .why > summary {
      min-height: 2rem;
      color: var(--accent, currentColor);
    }
    .after {
      color: var(--mute);
      font-size: 0.8125rem;
      font-weight: 600;
    }
    /*
     * Four in a row, flush with the card's content edges; two by two once four
     * chips of 5em no longer fit (never three and one): the clamp picks a
     * quarter or a half of the row.
     */
    .graces {
      display: grid;
      grid-template-columns: repeat(
        auto-fill,
        minmax(clamp(25% - 0.375rem, (20em + 1.5rem - 100%) * 999, 50% - 0.25rem), 1fr)
      );
      gap: 0.5rem;
      font-size: 0.875rem;
    }
    .graces button {
      min-height: 2.5rem;
      padding: 0 0.5rem;
      white-space: nowrap;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: transparent;
      color: var(--ink);
      font: inherit;
      cursor: pointer;
    }
    .graces button.chosen {
      border-color: var(--accent, currentColor);
      background: var(--accent, currentColor);
      color: var(--ion-color-primary-contrast, #fff);
      font-weight: 600;
    }
  `,
})
export class PushSectionComponent {
  readonly cluster = input<ClusterConfig>();

  private readonly native = inject(PushNative);
  private readonly registration = inject(PushRegistration);
  private readonly liveSync = inject(LiveSync);
  private readonly client = inject(AgentClient);
  private readonly toasts = inject(ToastController);
  private readonly language = inject(LanguageService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly nativeStatus = signal<NativePushStatus | null>(null);
  private readonly agent = signal<AgentPushView | null>(null);
  readonly busy = signal(false);
  /** The device's authenticity marker, read from the native store; never leaves the device. */
  readonly marker = signal<string | null>(null);
  /** The sign picker is open: turning the sign on, or changing it. */
  readonly picking = signal(false);
  /** "Advanced" starts open where a sign is on (people who chose one before it was optional see it), else closed. */
  readonly advancedOpen = signal(false);
  /** The live notification on this phone (Android); null where the build has none. */
  readonly liveMode = signal<LiveMode | null>(null);
  readonly liveModes = [
    { mode: 'off', label: 'push.liveOff' },
    { mode: 'outages', label: 'push.liveOutages' },
    { mode: 'all', label: 'push.liveAll' },
  ] as const;

  readonly clusterName = computed(() => this.cluster()?.name ?? '');
  readonly view = computed(() =>
    pushView(
      {
        demo: !!this.cluster()?.demo,
        native: this.nativeStatus(),
        agent: this.agent(),
        marker: this.marker(),
      },
      this.language.translator(),
    ),
  );

  constructor() {
    void this.native.status().then(async (s) => {
      this.nativeStatus.set(s);
      if (s.available) {
        const marker = await this.native.marker();
        this.marker.set(marker);
        this.advancedOpen.set(marker !== null);
        this.liveMode.set(await this.native.liveMode());
      }
    });
    effect(() => {
      const cluster = this.cluster();
      if (cluster && !cluster.demo) {
        void this.load(cluster);
      }
    });
  }

  private async load(cluster: ClusterConfig): Promise<void> {
    try {
      this.agent.set(await this.client.pushState(cluster));
    } catch {
      // An agent before native push (no /push) or out of reach: the section stays hidden.
      this.agent.set(null);
    }
  }

  /** Scrolls the section into view and focuses its button (the widget section's "Turn push on"). */
  reveal(): void {
    const el = this.host.nativeElement;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.querySelector<HTMLElement>('ion-button')?.focus({ preventScroll: true });
  }

  async toggle(): Promise<void> {
    const cluster = this.cluster();
    const action = this.view().action;
    if (!cluster || !action) {
      return;
    }
    await this.run(action);
  }

  advancedToggled(event: Event): void {
    this.advancedOpen.set((event.target as HTMLDetailsElement).open);
  }

  /**
   * The sign switch. On opens the picker; the sign is kept, and the switch
   * shows on, only once one is chosen (cancel leaves it off). Off forgets
   * the sign on this device, so pushes show without it.
   */
  async toggleSign(on: boolean, control: HTMLInputElement): Promise<void> {
    if (!on) {
      this.picking.update((open) => !open);
      return;
    }
    const tr = this.language.translator();
    this.picking.set(false);
    try {
      await this.native.removeMarker();
      this.marker.set(null);
      await this.toast(tr.t('push.markerRemoved'));
    } catch (err) {
      control.checked = on;
      await this.toast(describeError(err, tr), 'danger');
    }
  }

  async markerChosen(marker: string): Promise<void> {
    const tr = this.language.translator();
    this.picking.set(false);
    try {
      await this.native.setMarker(marker);
      this.marker.set(marker);
      await this.toast(tr.t('push.markerSaved'));
    } catch (err) {
      await this.toast(describeError(err, tr), 'danger');
    }
  }

  private async run(action: 'enable' | 'disable'): Promise<void> {
    const cluster = this.cluster();
    if (!cluster) {
      return;
    }
    const tr = this.language.translator();
    this.busy.set(true);
    try {
      if (action === 'enable') {
        const outcome = await this.registration.enable(cluster);
        await this.toast(
          tr.t(
            outcome === 'enabled'
              ? 'push.enabled'
              : outcome === 'denied'
                ? 'push.denied'
                : 'push.noRelay',
          ),
        );
      } else {
        await this.registration.disable(cluster);
        await this.toast(tr.t('push.disabled'));
      }
      await this.load(cluster);
    } catch (err) {
      await this.toast(describeError(err, tr), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  /** One setting per phone for all its clusters: it lives next to the push keys, not on the agent. */
  async setLive(mode: LiveMode): Promise<void> {
    const tr = this.language.translator();
    try {
      this.liveMode.set(await this.native.setLiveMode(mode));
      // On, every cluster asks the agent for the hourly status push that keeps the notification current; off, only widgets do.
      await this.registration.refreshRegistrations();
      this.liveSync.resend();
    } catch (err) {
      await this.toast(describeError(err, tr), 'danger');
    }
  }

  /**
   * The dead man's switch: a grace in minutes, or false for off; registered
   * again at once. `control`: its switch, which springs back when that fails
   * (the binding still holds the old value).
   */
  async setDeadman(deadman: number | false, control?: HTMLInputElement): Promise<void> {
    const cluster = this.cluster();
    if (!cluster) {
      return;
    }
    const tr = this.language.translator();
    this.busy.set(true);
    try {
      await this.registration.setDeadman(cluster, deadman);
      await this.load(cluster);
      await this.toast(
        deadman === false ? tr.t('push.deadmanOff') : tr.t('push.deadmanOn', { n: deadman }),
      );
    } catch (err) {
      if (control) {
        control.checked = deadman === false;
      }
      await this.toast(describeError(err, tr), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  async test(): Promise<void> {
    const cluster = this.cluster();
    if (!cluster) {
      return;
    }
    const tr = this.language.translator();
    this.busy.set(true);
    try {
      const { outcome } = await this.client.testPush(cluster);
      const result = pushTestResult(outcome, cluster.relayUrl, tr);
      await this.toast(result.message, result.color);
    } catch (err) {
      await this.toast(describeError(err, tr), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private async toast(message: string, color?: 'success' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({
      message,
      duration: 3000,
      position: 'bottom',
      ...(color ? { color } : {}),
    });
    await toast.present();
  }
}
