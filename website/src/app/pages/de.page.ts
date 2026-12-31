import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { componentGroups } from 'virtual:kubernanny-components';

import { SeoService } from '../core/seo.service';
import { HeroComponent } from '../landing/hero.component';
import { InstallComponent } from '../landing/install.component';
import { OverviewDeComponent } from '../landing/overview-de.component';
import { SupportComponent } from '../landing/support.component';

const COMPONENT_COUNT = componentGroups.reduce((sum, g) => sum + g.components.length, 0);

/** The German landing page: shorter than the English one, and it leads into the English docs. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HeroComponent, InstallComponent, OverviewDeComponent, SupportComponent],
  template: `
    <kn-hero lang="de" />
    <kn-install lang="de" />
    <kn-overview-de />
    <kn-support lang="de" />
  `,
})
export default class GermanHomePage {
  constructor() {
    inject(SeoService).set({
      fullTitle: 'Kubernanny: eine Ampel für deinen Kubernetes-Cluster',
      description: `Kubernetes-Gesundheit für Selfhoster, Open Source. Erkennt ${COMPONENT_COUNT} Komponenten, prüft sie gründlich und zeigt nur, was kaputt ist, mit Ursache und Lösung. Ende-zu-Ende verschlüsselt.`,
      path: '/de',
      lang: 'de',
    });
  }
}
