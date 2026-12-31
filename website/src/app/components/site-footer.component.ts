import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { SITE } from '../../site.config';
import { HOME, langOf } from '../core/language';
import { LanguageService } from '../core/language.service';

const TEXTS = {
  en: {
    pitch: SITE.pitch,
    fine: `Open source under ${SITE.licence}. No account, no telemetry, no backend of ours.`,
    by: 'A project by',
    product: 'Product',
    install: 'Install',
    demo: 'Live demo',
    components: 'Components',
    docs: 'Docs',
    configuration: 'Configuration',
    checks: 'Checks',
    protocol: 'Protocol',
    security: 'Security model',
    project: 'Project',
    sponsor: 'Sponsor',
    contributing: 'Contributing',
    vulnerability: 'Report a vulnerability',
    legal: 'Legal',
    imprint: 'Imprint',
    privacy: 'Privacy',
    licence: 'Licence',
  },
  de: {
    pitch: 'Die Nanny für deinen Cluster: eine Ampel, und nur, was kaputt ist, mit Ursache und Lösung.',
    fine: `Open Source unter ${SITE.licence}. Kein Konto, keine Telemetrie, kein Backend von uns.`,
    by: 'Ein Projekt von',
    product: 'Produkt',
    install: 'Installieren',
    demo: 'Live-Demo',
    components: 'Komponenten',
    docs: 'Doku (englisch)',
    configuration: 'Konfiguration',
    checks: 'Prüfungen',
    protocol: 'Protokoll',
    security: 'Sicherheitsmodell',
    project: 'Projekt',
    sponsor: 'Sponsern',
    contributing: 'Mitmachen',
    vulnerability: 'Sicherheitslücke melden',
    legal: 'Rechtliches',
    imprint: 'Impressum',
    privacy: 'Datenschutz',
    licence: 'Lizenz',
  },
};

@Component({
  selector: 'kn-site-footer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <footer>
      <div class="inner">
        <div class="about">
          <a [routerLink]="home()" class="brand">
            <img src="/favicon.svg" alt="" width="28" height="28" loading="lazy" />
            <span>Kubernanny</span>
          </a>
          <p>{{ t().pitch }}</p>
          <p class="fine">{{ t().fine }}</p>
          <p class="fine">
            {{ t().by }} <a [href]="site.author.url">{{ site.author.name }}</a> (<a [href]="site.author.github"
              >GitHub</a
            >).
          </p>
        </div>
        <nav aria-label="Footer">
          <div>
            <h2>{{ t().product }}</h2>
            <ul>
              <li>
                <a [routerLink]="home()" fragment="install">{{ t().install }}</a>
              </li>
              <li>
                <a [href]="site.demoUrl">{{ t().demo }}</a>
              </li>
              <li>
                <a routerLink="/docs/components">{{ t().components }}</a>
              </li>
              <li><a routerLink="/docs/roadmap">Roadmap</a></li>
            </ul>
          </div>
          <div>
            <h2>{{ t().docs }}</h2>
            <ul>
              <li>
                <a routerLink="/docs/configuration">{{ t().configuration }}</a>
              </li>
              <li>
                <a routerLink="/docs/checks">{{ t().checks }}</a>
              </li>
              <li>
                <a routerLink="/docs/protocol">{{ t().protocol }}</a>
              </li>
              <li>
                <a routerLink="/docs/security">{{ t().security }}</a>
              </li>
            </ul>
          </div>
          <div>
            <h2>{{ t().project }}</h2>
            <ul>
              <li><a [href]="site.repoUrl">GitHub</a></li>
              <li>
                <a [href]="site.sponsorsUrl">{{ t().sponsor }}</a>
              </li>
              <li><a [href]="site.kofiUrl">Ko-fi</a></li>
              <li>
                <a [href]="site.repoUrl + '/blob/main/CONTRIBUTING.md'">{{ t().contributing }}</a>
              </li>
              <li>
                <a [href]="site.repoUrl + '/blob/main/SECURITY.md'">{{ t().vulnerability }}</a>
              </li>
            </ul>
          </div>
          <div>
            <h2>{{ t().legal }}</h2>
            <ul>
              <li>
                <a routerLink="/imprint">{{ t().imprint }}</a>
              </li>
              <li>
                <a routerLink="/privacy">{{ t().privacy }}</a>
              </li>
              <li>
                <a [href]="site.repoUrl + '/blob/main/LICENSE'">{{ t().licence }}</a>
              </li>
            </ul>
          </div>
        </nav>
      </div>
    </footer>
  `,
  styles: `
    footer {
      border-top: 1px solid var(--line);
      background: var(--ground-deep);
      margin-top: 96px;
    }
    .inner {
      max-width: var(--page-max);
      margin: 0 auto;
      padding: 56px var(--gutter) 48px;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 40px;
    }
    @media (min-width: 900px) {
      .inner {
        grid-template-columns: minmax(0, 1.1fr) minmax(0, 2fr);
      }
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font: 700 1.125rem/1 var(--font-display);
      color: var(--ink);
      text-decoration: none;
    }
    .brand img {
      border-radius: 7px;
    }
    .about p {
      color: var(--ink-2);
      max-width: 36ch;
      margin: 14px 0 0;
    }
    .about .fine {
      color: var(--mute);
      font-size: 0.875rem;
    }
    .about .fine a {
      color: inherit;
      text-underline-offset: 3px;
    }
    .about .fine a:hover {
      color: var(--ink);
    }
    nav {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 32px 24px;
    }
    @media (min-width: 640px) {
      nav {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
    }
    h2 {
      font: 600 0.8125rem/1 var(--font-body);
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--mute);
      margin: 0 0 14px;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 10px;
    }
    li a {
      color: var(--ink-2);
      text-decoration: none;
    }
    li a:hover {
      color: var(--ink);
      text-decoration: underline;
      text-underline-offset: 3px;
    }
  `,
})
export class SiteFooterComponent {
  private readonly language = inject(LanguageService);
  protected readonly site = SITE;
  protected readonly t = computed(() => TEXTS[langOf(this.language.url())]);
  protected readonly home = computed(() => HOME[langOf(this.language.url())]);
}
