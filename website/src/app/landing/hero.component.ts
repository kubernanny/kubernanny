import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { componentGroups } from 'virtual:kubernanny-components';

import { SITE } from '../../site.config';
import { IconComponent } from '../components/icon.component';
import { NannyLogoComponent } from '../components/nanny-logo.component';
import type { Lang } from '../core/language';
import { SCREENSHOTS } from './screenshots';
import { storeLinks } from './stores';

const COMPONENT_COUNT = componentGroups.reduce((sum, g) => sum + g.components.length, 0);

const TEXTS = {
  en: {
    eyebrow: 'Kubernetes health for self-hosters',
    title: "Your cluster's nanny.",
    lead: 'A small agent in your cluster, an app on your phone. One light per cluster, and below it ',
    leadStrong: 'only what is broken',
    leadEnd: ': the cause, and the one action that usually fixes it.',
    demo: 'Try the live demo',
    install: 'Install with Helm',
    getApp: 'Get the app',
    factsLabel: 'At a glance',
    count: 'components recognised',
    facts: ['iPhone, Android and web', 'End-to-end encrypted', 'No account, no telemetry', 'Open source'],
    restart: 'Restart',
    phone: SCREENSHOTS.heroPhone,
  },
  de: {
    eyebrow: 'Kubernetes-Gesundheit für Selfhoster',
    title: 'Die Nanny für deinen Cluster.',
    lead: 'Ein kleiner Agent in deinem Cluster, eine App auf deinem Handy. Eine Ampel pro Cluster, und darunter ',
    leadStrong: 'nur, was kaputt ist',
    leadEnd: ': die Ursache und die eine Aktion, die meistens hilft.',
    demo: 'Live-Demo ansehen',
    install: 'Mit Helm installieren',
    getApp: 'App laden',
    factsLabel: 'Auf einen Blick',
    count: 'erkannte Komponenten',
    facts: ['iPhone, Android und Web', 'Ende-zu-Ende verschlüsselt', 'Kein Konto, keine Telemetrie', 'Open Source'],
    restart: 'Neu starten',
    phone: SCREENSHOTS.heroPhoneDe,
  },
};

@Component({
  selector: 'kn-hero',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, NannyLogoComponent],
  template: `
    <section class="hero" aria-labelledby="hero-title">
      <div class="backdrop" aria-hidden="true"></div>

      <div class="container grid">
        <div class="copy">
          <p class="eyebrow"><span class="live" aria-hidden="true"></span>{{ t().eyebrow }}</p>
          <h1 id="hero-title">{{ t().title }}</h1>
          <p class="lead">
            {{ t().lead }}<strong>{{ t().leadStrong }}</strong
            >{{ t().leadEnd }}
          </p>
          <div class="ctas">
            <a class="btn btn-primary" [href]="vm.demoUrl">
              <kn-icon name="play" />
              {{ t().demo }}
            </a>
            <a class="btn btn-ghost" href="#install">
              {{ t().install }}
              <kn-icon name="arrowRight" />
            </a>
          </div>
          @if (vm.stores.length > 0) {
            <ul class="stores" [attr.aria-label]="t().getApp">
              @for (store of vm.stores; track store.label) {
                <li>
                  <a class="btn btn-ghost" [href]="store.url" rel="noopener">
                    {{ store.label }}
                    <kn-icon name="external" />
                  </a>
                </li>
              }
            </ul>
          }
          <ul class="facts" [attr.aria-label]="t().factsLabel">
            <li>
              <strong>{{ vm.count }}</strong> {{ t().count }}
            </li>
            @for (fact of t().facts; track fact) {
              <li>{{ fact }}{{ $last ? ', ' + vm.licence : '' }}</li>
            }
          </ul>
        </div>

        <div class="visual">
          <div class="halo" aria-hidden="true"></div>
          <figure class="phone">
            <picture>
              @if (t().phone.light; as light) {
                <source media="(prefers-color-scheme: light)" [attr.srcset]="light" />
              }
              <img
                [src]="t().phone.src"
                [alt]="t().phone.alt"
                [width]="t().phone.width"
                [height]="t().phone.height"
                fetchpriority="high"
                decoding="async"
              />
            </picture>
          </figure>
          <kn-nanny-logo class="nanny" />
          <div class="chip chip-fix" aria-hidden="true">
            <span class="dot crit"></span>
            CrashLoopBackOff
            <span class="action">{{ t().restart }}</span>
          </div>
        </div>
      </div>
    </section>
  `,
  styleUrl: './hero.component.css',
})
export class HeroComponent {
  readonly lang = input<Lang>('en');
  protected readonly t = computed(() => TEXTS[this.lang()]);
  protected readonly vm = {
    demoUrl: SITE.demoUrl,
    licence: SITE.licence,
    count: COMPONENT_COUNT,
    stores: storeLinks(),
  };
}
