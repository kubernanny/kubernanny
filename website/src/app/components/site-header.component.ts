import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

import { SITE } from '../../site.config';
import { HOME, langOf, otherLanguage } from '../core/language';
import { LanguageService } from '../core/language.service';
import { IconComponent } from './icon.component';

const TEXTS = {
  en: {
    home: 'Kubernanny, home',
    docs: 'Docs',
    security: 'Security',
    github: 'Kubernanny on GitHub',
    install: 'Install',
  },
  de: {
    home: 'Kubernanny, Startseite',
    docs: 'Doku',
    security: 'Sicherheit',
    github: 'Kubernanny auf GitHub',
    install: 'Installieren',
  },
};

@Component({
  selector: 'kn-site-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, IconComponent],
  template: `
    <header class="bar">
      <div class="inner">
        <a [routerLink]="home()" class="brand" [attr.aria-label]="t().home">
          <img src="/favicon.svg" alt="" width="32" height="32" />
          <span>Kubernanny</span>
        </a>
        <nav aria-label="Main">
          <a routerLink="/docs" routerLinkActive="active" ariaCurrentWhenActive="page">{{ t().docs }}</a>
          <a routerLink="/docs/security" class="wide-only" routerLinkActive="active" ariaCurrentWhenActive="page">{{
            t().security
          }}</a>
          <a [href]="site.demoUrl" class="wide-only">Demo</a>
          <a [href]="site.repoUrl" class="icon-link" [class.gives-way]="other()" [attr.aria-label]="t().github">
            <kn-icon name="github" />
            <span class="wide-only">GitHub</span>
          </a>
          @if (other(); as other) {
            <a
              [routerLink]="other.route"
              [attr.hreflang]="other.lang"
              [attr.lang]="other.lang"
              [attr.aria-label]="other.label"
            >
              <span class="wide-only">{{ other.label }}</span>
              <span class="narrow-only">{{ other.lang.toUpperCase() }}</span>
            </a>
          }
          <a [routerLink]="home()" fragment="install" class="btn btn-small btn-primary">{{ t().install }}</a>
        </nav>
      </div>
    </header>
  `,
  styles: `
    :host {
      position: sticky;
      top: 0;
      z-index: 20;
      display: block;
    }
    .bar {
      background: color-mix(in srgb, var(--ground) 78%, transparent);
      backdrop-filter: saturate(1.4) blur(14px);
      -webkit-backdrop-filter: saturate(1.4) blur(14px);
      border-bottom: 1px solid var(--line);
    }
    .inner {
      max-width: var(--page-max);
      margin: 0 auto;
      padding: 0 var(--gutter);
      height: var(--header-h);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font: 700 1.1875rem/1 var(--font-display);
      letter-spacing: -0.01em;
      color: var(--ink);
      text-decoration: none;
    }
    .brand img {
      border-radius: 8px;
    }
    nav {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    nav a:not(.btn) {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 10px;
      border-radius: var(--radius-s);
      color: var(--ink-2);
      text-decoration: none;
      font-weight: 600;
      font-size: 0.9375rem;
    }
    nav a:not(.btn):hover,
    nav a.active {
      color: var(--ink);
      background: var(--raise);
    }
    .btn-small {
      margin-left: 6px;
    }
    .narrow-only {
      display: none;
    }
    /* On a phone the bar has no room for this next to the language; the footer has it too. */
    @media (max-width: 479px) {
      nav a.gives-way:not(.btn) {
        display: none;
      }
      nav a:not(.btn) {
        padding: 8px 6px;
      }
    }
    @media (max-width: 379px) {
      .brand span {
        display: none;
      }
    }
    @media (max-width: 719px) {
      .narrow-only {
        display: inline;
      }
      .wide-only {
        display: none !important;
      }
    }
  `,
})
export class SiteHeaderComponent {
  private readonly language = inject(LanguageService);
  protected readonly site = SITE;
  protected readonly t = computed(() => TEXTS[langOf(this.language.url())]);
  protected readonly home = computed(() => HOME[langOf(this.language.url())]);
  protected readonly other = computed(() => otherLanguage(this.language.url()));
}
