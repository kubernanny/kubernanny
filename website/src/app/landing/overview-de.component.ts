import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { IconComponent, type IconName } from '../components/icon.component';

interface Card {
  icon: IconName;
  title: string;
  text: string;
  link?: { route: string; label: string };
}

interface Section {
  id: string;
  eyebrow: string;
  title: string;
  sub: string;
  cards: Card[];
}

/**
 * The German page says in two short sections what the English one spreads over
 * features, showcase, security and questions. The facts are those of
 * docs/CHECKS.md, docs/COMMUNICATION.md and docs/PERMISSIONS.md; keep them in
 * step when the agent changes.
 */
const SECTIONS: Section[] = [
  {
    id: 'checks',
    eyebrow: 'Was geprüft wird',
    title: 'Kennt deine Dienste. Sagt nur, was zählt.',
    sub: 'Kubernanny erkennt selbst, was bei dir läuft, und prüft es so, wie du es von Hand tun würdest. Kein Dashboard zu bauen, keine Regel zu schreiben.',
    cards: [
      {
        icon: 'radar',
        title: 'Cluster',
        text: 'Nodes, etcd mit Quorum und Snapshots, Zertifikate, DNS. Dazu zwei Fragen vorab: Was fällt aus, wenn ein Node stirbt, und klappt das nächste Kubernetes-Upgrade?',
      },
      {
        icon: 'stethoscope',
        title: 'Workloads',
        text: 'CrashLoopBackOff mit den Logs des abgestürzten Laufs, hängende Rollouts, fehlgeschlagene CronJobs und Neustarts mit Grund, etwa am Speicherlimit.',
      },
      {
        icon: 'clock',
        title: 'Speicher und Backups',
        text: 'Volumes, die voll laufen, und auf einen Blick, wann CloudNativePG, Longhorn, etcd und Velero zuletzt gesichert haben. Und was noch gar kein Backup hat.',
      },
      {
        icon: 'toggle',
        title: 'Deine Dienste',
        text: 'Argo CD, cert-manager, Prometheus, Loki und viele mehr, jeder mit eigenen Prüfungen und einer Detailseite.',
        link: { route: '/docs/components', label: 'Alle Komponenten' },
      },
    ],
  },
  {
    id: 'security',
    eyebrow: 'Sicherheit und Datenschutz',
    title: 'Aus deinem Cluster geht nur, was du einschaltest.',
    sub: 'Kein Konto, keine Telemetrie, keine Werbung. Die App spricht direkt mit deinem Agent, jeder Aufruf ist Ende-zu-Ende verschlüsselt.',
    cards: [
      {
        icon: 'relay',
        title: 'Unterwegs: das Relay',
        text: 'Standardmäßig aus. Es leitet versiegelte Nachrichten weiter und sieht, welcher Agent wann wie viel schickt und die IP-Adresse deines Handys, aber keinen Inhalt. Du kannst auch dein eigenes betreiben.',
        link: { route: '/docs/communication', label: 'Jede Verbindung' },
      },
      {
        icon: 'bell',
        title: 'Benachrichtigungen',
        text: 'Über ntfy oder einen Webhook deiner Wahl, oder als Push aufs Handy. Der Push läuft über Google und bei iPhones über Apple, sein Text ist für dein Gerät verschlüsselt.',
        link: { route: '/docs/notifications', label: 'Benachrichtigungen' },
      },
      {
        icon: 'wrench',
        title: 'Aktionen',
        text: 'Nur bei einem offenen Problem und nur das, was dieses Problem braucht. Das Ziel nimmt der Agent aus seiner eigenen Prüfung, nie aus der Anfrage. Mit rbac.allowActions=false liest er nur.',
        link: { route: '/docs/permissions', label: 'Jede Berechtigung' },
      },
      {
        icon: 'radar',
        title: 'Abfragen nach außen',
        text: 'Standardmäßig aus: ob es für deine Komponenten bekannte Sicherheitslücken oder neue Versionen gibt. Eingeschaltet gehen nur Namen und Versionen hinaus.',
        link: { route: '/docs/security', label: 'Sicherheitsmodell' },
      },
    ],
  },
];

@Component({
  selector: 'kn-overview-de',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent],
  template: `
    @for (s of sections; track s.id) {
      <section [id]="s.id" class="container" [attr.aria-labelledby]="s.id + '-title'">
        <header class="head">
          <p class="eyebrow">{{ s.eyebrow }}</p>
          <h2 [id]="s.id + '-title'">{{ s.title }}</h2>
          <p class="sub">{{ s.sub }}</p>
        </header>
        <div class="cards">
          @for (c of s.cards; track c.title) {
            <article class="card">
              <span class="icon"><kn-icon [name]="c.icon" /></span>
              <h3>{{ c.title }}</h3>
              <p>{{ c.text }}</p>
              @if (c.link; as link) {
                <a [routerLink]="link.route" hreflang="en">{{ link.label }} <kn-icon name="arrowRight" /></a>
              }
            </article>
          }
        </div>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    section {
      padding-top: 96px;
    }
    .head {
      max-width: 760px;
      margin-bottom: 40px;
    }
    h2 {
      margin: 14px 0 0;
      font-size: clamp(2rem, 1.5rem + 2.2vw, 3.125rem);
      font-weight: 800;
      letter-spacing: -0.03em;
    }
    .sub {
      margin: 18px 0 0;
      color: var(--ink-2);
      font-size: 1.125rem;
    }
    .cards {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 16px;
    }
    @media (min-width: 720px) {
      .cards {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (min-width: 1100px) {
      .cards {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
    }
    .card {
      display: flex;
      flex-direction: column;
      padding: 24px;
      border-radius: var(--radius-l);
      border: 1px solid var(--line);
      background: var(--surface);
    }
    .icon {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 1px solid color-mix(in srgb, var(--ok) 40%, transparent);
      background: var(--ok-soft);
      color: var(--ok);
      --icon-size: 22px;
    }
    h3 {
      margin: 18px 0 8px;
      font-size: 1.1875rem;
      font-weight: 700;
    }
    .card p {
      margin: 0 0 18px;
      color: var(--ink-2);
      font-size: 0.96875rem;
      hyphens: auto;
      overflow-wrap: anywhere;
    }
    a {
      margin-top: auto;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 650;
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
  `,
})
export class OverviewDeComponent {
  protected readonly sections = SECTIONS;
}
