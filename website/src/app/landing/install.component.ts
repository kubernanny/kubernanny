import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { SITE } from '../../site.config';
import { CopyButtonComponent } from '../components/copy-button.component';
import { IconComponent } from '../components/icon.component';
import type { Lang } from '../core/language';
import { qrModules } from './pseudo-qr';

const TEXTS = {
  en: {
    eyebrow: 'Install',
    title: 'Running in a minute.',
    sub: 'One Helm release in the cluster you want to watch. No account to create, no cloud in between, nothing to configure for the defaults.',
    chart: 'Install the chart',
    chartWhat: 'the Helm install command',
    log: 'Read its log',
    logWhat: 'the logs command',
    logNote: "It prints a QR code, a one-time pairing code (valid for an hour) and the agent's public key.",
    scan: 'Scan the QR code',
    scanNote:
      "With your phone's camera, or open the link in a browser. Your device creates its own key pair, which never leaves it. That's the whole setup.",
    looking: 'Just looking?',
    lookingText: 'Run the agent with a demo cluster on your laptop:',
    demoWhat: 'the demo command',
  },
  de: {
    eyebrow: 'Installation',
    title: 'In einer Minute eingerichtet.',
    sub: 'Ein Helm-Release in dem Cluster, den du im Blick haben willst. Kein Konto, keine Cloud dazwischen, und für die Standardwerte nichts zu konfigurieren.',
    chart: 'Chart installieren',
    chartWhat: 'Helm-Befehl',
    log: 'Log lesen',
    logWhat: 'Log-Befehl',
    logNote:
      'Dort stehen ein QR-Code, ein Einmal-Code zum Koppeln (eine Stunde gültig) und der öffentliche Schlüssel des Agents.',
    scan: 'QR-Code scannen',
    scanNote:
      'Mit der Handykamera, oder du öffnest den Link im Browser. Dein Gerät erzeugt sein eigenes Schlüsselpaar, der private Schlüssel verlässt es nie. Das war die ganze Einrichtung.',
    looking: 'Nur mal schauen?',
    lookingText: 'Starte den Agent mit einem Demo-Cluster auf deinem Laptop:',
    demoWhat: 'Demo-Befehl',
  },
};

@Component({
  selector: 'kn-install',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CopyButtonComponent, IconComponent],
  template: `
    <section id="install" class="container install" aria-labelledby="install-title">
      <div class="intro">
        <p class="eyebrow">{{ t().eyebrow }}</p>
        <h2 id="install-title">{{ t().title }}</h2>
        <p class="sub">{{ t().sub }}</p>
        <div class="other">
          @if (lang() === 'de') {
            <p>
              <strong>Andere Wege:</strong>&ngsp;<code>kubectl apply</code>, oder aus deinem GitOps-Repository mit
              <a routerLink="/docs/gitops">Argo CD oder Flux</a>.
            </p>
            <p>
              <strong>Kein Ingress?</strong> Ein Port-Forward auf den Service reicht: Der Agent liefert die ganze
              Weboberfläche selbst aus. <a routerLink="/docs/configuration">Konfiguration</a>
            </p>
            <p>Die Doku ist auf Englisch.</p>
          } @else {
            <p>
              <strong>Other ways:</strong>
              <!-- x-release-please-start-version -->
              <!-- The version changes the length of this line with every release. -->
              <!-- prettier-ignore -->
              <code>kubectl apply -f https://raw.githubusercontent.com/kubernanny/kubernanny/v0.11.1/deploy/install.yaml</code
              >, or from your GitOps repository with <a routerLink="/docs/gitops">Argo CD or Flux</a>.
              <!-- x-release-please-end -->
            </p>
            <p>
              <strong>No ingress?</strong> Port-forward the service: the agent serves the full web UI itself.
              <a routerLink="/docs/configuration">Configuration</a>
            </p>
          }
        </div>
      </div>

      <ol class="steps">
        <li class="step">
          <span class="num" aria-hidden="true">1</span>
          <div class="body">
            <h3>{{ t().chart }}</h3>
            <div class="term">
              <div class="term-head">
                <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
                <kn-copy-button [text]="vm.helm" [what]="t().chartWhat" [lang]="lang()" />
              </div>
              <pre><code>@for (line of vm.helmLines; track $index) {<span class="line" [class.cont]="!$first">@if ($first) {<span class="prompt" aria-hidden="true">$ </span>}{{ line }}</span>}</code></pre>
            </div>
          </div>
        </li>
        <li class="step">
          <span class="num" aria-hidden="true">2</span>
          <div class="body">
            <h3>{{ t().log }}</h3>
            <div class="term">
              <div class="term-head">
                <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
                <kn-copy-button [text]="vm.logs" [what]="t().logWhat" [lang]="lang()" />
              </div>
              <pre><code><span class="prompt" aria-hidden="true">$ </span>{{ vm.logs }}</code></pre>
            </div>
            <p class="note">{{ t().logNote }}</p>
          </div>
        </li>
        <li class="step">
          <span class="num" aria-hidden="true">3</span>
          <div class="body scan">
            <div>
              <h3>{{ t().scan }}</h3>
              <p class="note">{{ t().scanNote }}</p>
            </div>
            <svg class="qr" viewBox="0 0 25 25" aria-hidden="true" shape-rendering="crispEdges">
              @for (m of vm.qr; track $index) {
                <rect [attr.x]="m.x" [attr.y]="m.y" width="1" height="1" />
              }
            </svg>
          </div>
        </li>
      </ol>

      <div class="try">
        <kn-icon name="terminal" />
        <p>
          <strong>{{ t().looking }}</strong> {{ t().lookingText }}
        </p>
        <div class="try-cmd">
          <code>{{ vm.demo }}</code>
          <kn-copy-button [text]="vm.demo" [what]="t().demoWhat" [lang]="lang()" />
        </div>
      </div>
    </section>
  `,
  styleUrl: './install.component.css',
})
export class InstallComponent {
  readonly lang = input<Lang>('en');
  protected readonly t = computed(() => TEXTS[this.lang()]);
  protected readonly vm = {
    helm: SITE.install.helm,
    // Shown over three lines; the copy button copies the one-line command.
    helmLines: [
      'helm install kubernanny \\',
      'oci://ghcr.io/kubernanny/charts/kubernanny \\',
      '-n kubernanny --create-namespace',
    ],
    logs: SITE.install.logs,
    demo: SITE.install.demo,
    qr: qrModules(),
  };
}
