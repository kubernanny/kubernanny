import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { SiteFooterComponent } from './components/site-footer.component';
import { SiteHeaderComponent } from './components/site-header.component';
import { langOf } from './core/language';
import { LanguageService } from './core/language.service';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, SiteHeaderComponent, SiteFooterComponent],
  template: `
    <a class="skip-link" href="#main">{{ skip() }}</a>
    <kn-site-header />
    <main id="main" tabindex="-1">
      <router-outlet />
    </main>
    <kn-site-footer />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100vh;
    }
    main {
      flex: 1;
      outline: none;
    }
  `,
})
export class App {
  private readonly language = inject(LanguageService);
  protected readonly skip = computed(() =>
    langOf(this.language.url()) === 'de' ? 'Zum Inhalt springen' : 'Skip to content',
  );
}
