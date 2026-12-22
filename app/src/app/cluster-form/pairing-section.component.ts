import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { IonButton, IonIcon, ToastController } from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import { ClusterConfig } from '../core/agent.model';
import { AgentClient, describeError } from '../core/agent-client.service';
import { externalUrl } from '../core/external-url';
import { pairingRoute } from '../core/pairing-link';
import { qrPath } from '../core/qr-path';
import { LanguageService } from '../i18n/language.service';

/** Asks the agent for a one-time pairing code, to add another device. */
@Component({
  selector: 'app-pairing-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, IonButton, IonIcon],
  template: `
    <ng-container *transloco="let t">
      <section>
        <h2>{{ t('form.pairAnother') }}</h2>
        @if (pairing(); as p) {
          <p class="hint">{{ p.qr ? t('form.scanHint') : t('form.codeHint') }}</p>
          @if (p.qr; as qr) {
            <svg
              class="qr"
              [attr.viewBox]="qr.viewBox"
              role="img"
              [attr.aria-label]="t('form.qrLabel')"
              shape-rendering="crispEdges"
            >
              <path [attr.d]="qr.path" />
            </svg>
          }
          <p class="code display">{{ p.display }}</p>
          @if (p.app || p.web) {
            <details>
              <summary>
                <ion-icon name="chevron-forward" aria-hidden="true" />{{ t('form.pairingLinks') }}
              </summary>
              @if (p.app) {
                <a class="link" [href]="p.app">{{ p.app }}</a>
              }
              @if (p.web) {
                <a class="link" [href]="p.web" target="_blank" rel="noopener noreferrer">{{
                  p.web
                }}</a>
              }
            </details>
          }
        } @else {
          <ion-button fill="outline" (click)="newCode()">{{ t('form.newCode') }}</ion-button>
        }
      </section>
    </ng-container>
  `,
  styleUrl: './form-section.css',
  styles: `
    :host {
      display: block;
    }
    /* White in dark mode too: scanners want dark modules on a light ground. */
    .qr {
      width: min(100%, 15rem);
      border-radius: var(--radius-m);
      background: #fff;
      fill: #000;
    }
    .code {
      font-size: 2rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      margin: 0;
    }
    .link {
      display: block;
      font-size: 0.8125rem;
      overflow-wrap: anywhere;
    }
    .link + .link {
      margin-top: 0.5rem;
    }
  `,
})
export class PairingSectionComponent {
  readonly cluster = input<ClusterConfig>();

  private readonly client = inject(AgentClient);
  private readonly toasts = inject(ToastController);
  private readonly language = inject(LanguageService);

  readonly pairing = signal<{
    display: string;
    qr: { viewBox: string; path: string } | null;
    app: string | null;
    web: string | null;
  } | null>(null);

  async newCode(): Promise<void> {
    const cluster = this.cluster();
    if (!cluster) {
      return;
    }
    try {
      const { code, app, web } = await this.client.newPairingCode(cluster);
      // Links from the agent: only a real pairing link and a web address are offered.
      const link = pairingRoute(app) ? app : null;
      this.pairing.set({
        display: `${code.slice(0, 5)}-${code.slice(5)}`,
        qr: link ? qrPath(link) : null,
        app: link,
        web: externalUrl(web),
      });
    } catch (err) {
      const toast = await this.toasts.create({
        message: describeError(err, this.language.translator()),
        duration: 3000,
        position: 'bottom',
      });
      await toast.present();
    }
  }
}
