import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  ActionSheetController,
  AlertController,
  IonIcon,
  IonSpinner,
  ModalController,
  ToastController,
} from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import { ActionButton, exploreUrl, IssueCard, UnavailableHint } from '../cluster/cluster-view';
import { confirmSync } from '../cluster/sync-options-sheet';
import { ACCEPT_CHOICES } from '../cluster/vulnerability-acceptance';
import { ClusterConfig, LogFeatures, SyncOptions } from '../core/agent.model';
import { AgentClient, describeError } from '../core/agent-client.service';
import { copyText } from '../core/share';
import { TranslationKey } from '../i18n/dictionary';
import { LanguageService } from '../i18n/language.service';
import { LogsModal } from './logs-modal';

export const SILENCE_CHOICES: readonly { hours: number; label: TranslationKey }[] = [
  { hours: 1, label: 'issues.hour' },
  { hours: 8, label: 'issues.hours8' },
  { hours: 24, label: 'issues.day' },
  { hours: 168, label: 'issues.week' },
];

/** Problems with their cause and the actions the agent offers for them. */
@Component({
  selector: 'app-issue-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, IonIcon, IonSpinner],
  template: `
    <ng-container *transloco="let t">
      <ul>
        @for (item of cards(); track item.issue.id) {
          <li [class]="'tone-' + item.tone">
            <ion-icon [name]="item.icon" aria-hidden="true" />
            <div class="body">
              <div class="head">
                <div class="title">{{ item.issue.title }}</div>
                @if (item.explain) {
                  <button
                    type="button"
                    class="info"
                    [attr.aria-expanded]="openInfo() === item.issue.id"
                    [attr.aria-label]="t('issues.howMeasured')"
                    [title]="t('issues.howMeasured')"
                    (click)="toggleInfo(item)"
                  >
                    <ion-icon name="information-circle-outline" aria-hidden="true" />
                  </button>
                }
              </div>
              @if (item.explain && openInfo() === item.issue.id) {
                <div class="explain">
                  <p>{{ item.explain }}</p>
                  @if (item.docsUrl) {
                    <a [href]="item.docsUrl" target="_blank" rel="noopener noreferrer"
                      >{{ t('issues.moreInDocs') }}<ion-icon name="open-outline" aria-hidden="true"
                    /></a>
                  }
                </div>
              }
              @if (item.change; as ch) {
                <div class="change">
                  <ion-icon name="git-pull-request-outline" aria-hidden="true" />
                  <span>{{ ch.text }}</span>
                  @if (ch.canRollback) {
                    <button type="button" class="quiet" (click)="rollback.emit()">
                      {{ t('issues.rollback') }}
                    </button>
                  }
                </div>
              }
              <p class="cause">{{ item.issue.cause }}</p>
              @if (item.facts.length > 0) {
                <dl class="facts">
                  @for (f of item.facts; track f.label) {
                    <div [class]="'fact ' + (f.tone ?? 'plain')">
                      <dt>{{ f.label }}</dt>
                      <dd>{{ f.value }}</dd>
                    </div>
                  }
                </dl>
              }
              @if (item.hasLogs && (logFeatures()?.context || explore()[item.issue.id])) {
                <div class="log-links">
                  @if (logFeatures()?.context) {
                    <button type="button" class="quiet" (click)="openLogs(item)">
                      <ion-icon name="document-text-outline" aria-hidden="true" />
                      {{ t('logs.aroundProblem') }}
                    </button>
                  }
                  @if (explore()[item.issue.id]; as url) {
                    <a class="grafana" [href]="url" target="_blank" rel="noopener noreferrer">
                      <ion-icon name="open-outline" aria-hidden="true" />
                      {{ t('logs.inGrafana') }}
                    </a>
                  }
                </div>
              }
              @if (item.advisoryLinks.length > 0) {
                <ul class="advisories" [attr.aria-label]="t('issues.advisories')">
                  @for (a of item.advisoryLinks; track a.id) {
                    <li>
                      <a [href]="a.url" target="_blank" rel="noopener noreferrer"
                        >{{ a.id }}<ion-icon name="open-outline" aria-hidden="true"
                      /></a>
                      @if (item.acceptComponent) {
                        <button
                          type="button"
                          class="accept"
                          [disabled]="busy() !== null"
                          [attr.aria-label]="t('issues.acceptLabel', { id: a.id })"
                          (click)="accept(item, a.id)"
                        >
                          {{ t('issues.accept') }}
                        </button>
                      }
                    </li>
                  }
                </ul>
              }
              <div class="meta">
                <span>
                  {{ item.area }}, {{ item.sinceText }}
                  @if (item.silencedText) {
                    <span class="silenced"
                      ><ion-icon name="notifications-off-outline" aria-hidden="true" />{{
                        item.silencedText
                      }}</span
                    >
                  }
                </span>
                @if (item.buttons.length === 0 && item.canSilence) {
                  <!-- Nothing to fix from here: the mute icon sits on this row instead of a row of its own. -->
                  <button
                    type="button"
                    class="quiet icon-only inline"
                    [disabled]="busy() !== null"
                    (click)="silence(item)"
                    [attr.aria-label]="t('issues.silence')"
                    [title]="t('issues.silence')"
                  >
                    <ion-icon name="notifications-off-outline" aria-hidden="true" />
                  </button>
                }
              </div>
              @if (item.buttons.length > 0 || item.silencedText) {
                <div class="actions">
                  @for (button of item.buttons; track button.type + button.index) {
                    @if (button.emphasis !== 'secondary') {
                      <button
                        type="button"
                        [class]="button.emphasis"
                        [disabled]="busy() !== null"
                        (click)="run(item, button)"
                      >
                        @if (busy() === item.issue.id + button.type + button.index) {
                          <ion-spinner name="crescent" />
                        } @else {
                          <ion-icon [name]="button.icon" aria-hidden="true" />
                        }
                        {{ button.label }}
                      </button>
                    }
                  }
                  @if (item.canSilence) {
                    <button
                      type="button"
                      class="quiet icon-only"
                      [disabled]="busy() !== null"
                      (click)="silence(item)"
                      [attr.aria-label]="t('issues.silence')"
                      [title]="t('issues.silence')"
                    >
                      <ion-icon name="notifications-off-outline" aria-hidden="true" />
                    </button>
                  } @else if (item.silencedText) {
                    <button
                      type="button"
                      class="quiet"
                      [disabled]="busy() !== null"
                      (click)="unsilence(item)"
                    >
                      <ion-icon name="notifications-outline" aria-hidden="true" />
                      {{ t('issues.unsilence') }}
                    </button>
                  }
                </div>
                <!-- A second choice (the crash loop's restart) sits on a row of its own, with when it helps. -->
                @for (button of item.buttons; track button.type + button.index) {
                  @if (button.emphasis === 'secondary') {
                    <div class="second">
                      <button
                        type="button"
                        class="secondary"
                        [disabled]="busy() !== null"
                        (click)="run(item, button)"
                      >
                        @if (busy() === item.issue.id + button.type + button.index) {
                          <ion-spinner name="crescent" />
                        } @else {
                          <ion-icon [name]="button.icon" aria-hidden="true" />
                        }
                        {{ button.label }}
                      </button>
                      @if (button.hint) {
                        <p class="hint">{{ button.hint }}</p>
                      }
                    </div>
                  }
                }
              }
              @if (item.unavailable.length > 0) {
                <!-- What else would fit, switched off: tapping says why and how to switch it on. -->
                <div class="unavailable">
                  <span class="lead">{{ t('issues.alsoPossible') }}</span>
                  @for (u of item.unavailable; track u.type) {
                    <button
                      type="button"
                      class="link"
                      [disabled]="busy() !== null"
                      (click)="explain(u)"
                    >
                      <ion-icon name="lock-closed-outline" aria-hidden="true" />
                      <span
                        ><span class="name">{{ u.label }}</span>
                        <span class="why">&nbsp;· {{ u.reason }}</span></span
                      >
                    </button>
                  }
                </div>
              }
            </div>
          </li>
        }
      </ul>
    </ng-container>
  `,
  styles: `
    .head {
      display: flex;
      align-items: flex-start;
      gap: 0.4rem;
    }
    .head .title {
      flex: 1;
      min-width: 0;
    }
    button.info {
      flex: none;
      padding: 0.1rem;
      margin: -0.1rem -0.2rem 0 0;
      border: 0;
      background: none;
      border-radius: 50%;
    }
    button.info ion-icon {
      color: var(--mute);
      font-size: 1.15rem;
    }
    button.info[aria-expanded='true'] ion-icon {
      color: var(--accent);
    }
    .explain {
      margin: 0.45rem 0 0;
      padding: 0.6rem 0.75rem;
      border-radius: var(--radius-m);
      background: var(--raise);
      color: var(--ink-2);
      font-size: 0.8125rem;
      line-height: 1.45;
    }
    .explain p {
      margin: 0;
    }
    .explain a {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      margin-top: 0.35rem;
      color: var(--accent);
    }
    .explain a ion-icon {
      color: inherit;
      font-size: 0.85rem;
      margin: 0;
    }
    .change {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.35rem 0.5rem;
      margin: 0.45rem 0 0;
      padding: 0.45rem 0.65rem;
      border-radius: var(--radius-m);
      background: var(--warn-soft);
      color: var(--ink);
      font-size: 0.8125rem;
      line-height: 1.4;
    }
    .change ion-icon {
      color: var(--warn);
      font-size: 1rem;
      margin: 0;
    }
    .change span {
      flex: 1 1 12rem;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .change button {
      padding: 0.3rem 0.7rem;
      font-size: 0.8125rem;
    }
    .facts {
      display: grid;
      grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
      gap: 0.15rem 0.75rem;
      margin: 0.5rem 0 0;
      font-size: 0.8125rem;
      line-height: 1.4;
    }
    .fact {
      display: contents;
    }
    .fact dt {
      color: var(--mute);
    }
    .fact dd {
      margin: 0;
      color: var(--ink-2);
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    .fact.warning dd {
      color: var(--warn);
    }
    .fact.critical dd {
      color: var(--crit);
    }
    .log-links {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 0.9rem;
      margin-top: 0.6rem;
    }
    .log-links .grafana {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      color: var(--accent);
      font-size: 0.875rem;
      font-weight: 600;
      text-decoration: none;
    }
    .log-links .grafana ion-icon {
      color: inherit;
      font-size: 1rem;
      margin: 0;
    }
    .unavailable {
      margin: 0.6rem 0 0;
      color: var(--mute);
      font-size: 0.8125rem;
      line-height: 1.4;
    }
    .unavailable .lead {
      display: block;
      margin-bottom: 0.15rem;
    }
    .unavailable .link {
      display: flex;
      align-items: flex-start;
      gap: 0.4rem;
      width: 100%;
      padding: 0.2rem 0;
      background: none;
      border: 0;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .unavailable .link ion-icon {
      color: var(--mute);
      font-size: 0.85rem;
      margin: 0.15rem 0 0;
    }
    .unavailable .name {
      color: var(--ink-2);
      text-decoration: underline;
      text-decoration-color: var(--line);
      text-underline-offset: 0.2em;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 2px;
      grid-template-columns: minmax(0, 1fr);
      border-radius: var(--radius-l);
      overflow: hidden;
    }
    li {
      display: flex;
      gap: 0.85rem;
      min-width: 0;
      padding: 1rem 1rem 1rem 0.9rem;
      background: var(--surface);
      box-shadow: inset 3px 0 0 var(--tone);
    }
    ion-icon {
      flex: none;
      color: var(--tone);
      font-size: 1.3rem;
      margin-top: 0.1rem;
    }
    .body {
      min-width: 0;
      flex: 1;
    }
    .title {
      font-weight: 650;
      font-size: 1rem;
      line-height: 1.3;
      overflow-wrap: anywhere;
    }
    .cause {
      margin: 0.3rem 0 0;
      color: var(--ink-2);
      font-size: 0.9375rem;
      line-height: 1.45;
      overflow-wrap: anywhere;
    }
    .meta {
      margin-top: 0.4rem;
      color: var(--mute);
      font-size: 0.8125rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .meta .inline {
      flex: none;
      padding: 0.35rem 0.5rem;
      margin: -0.35rem 0;
    }
    /* One row: what fixes it first, the quiet silence as an icon at the end; scrolls sideways rather than stacking. */
    .actions {
      display: flex;
      flex-wrap: nowrap;
      gap: 0.5rem;
      margin-top: 0.75rem;
      overflow-x: auto;
      scrollbar-width: none;
      /* Fades out at the right edge when the buttons go on past it, so the row reads as one that scrolls. */
      mask-image: linear-gradient(to right, #000 calc(100% - 1.25rem), transparent);
      padding-right: 1.25rem;
    }
    .actions button {
      flex: none;
      /* Each button keeps its one-line width; only a label wider than the whole row (large text) wraps instead of running under the fade. */
      max-width: 100%;
      text-align: left;
    }
    .actions .icon-only {
      padding: 0.5rem 0.6rem;
      margin-left: auto;
    }
    button {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.5rem 0.8rem;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--raise);
      color: var(--ink);
      font: inherit;
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
    }
    button ion-icon {
      color: var(--accent);
      font-size: 1rem;
      margin: 0;
    }
    button:hover:not(:disabled) {
      border-color: var(--accent);
    }
    button:disabled {
      opacity: 0.55;
      cursor: default;
    }
    ion-spinner {
      width: 1rem;
      height: 1rem;
    }
    button.quiet {
      background: transparent;
    }
    /* What to try first: filled. A second choice (the crash loop's restart): no fill, lighter text, explained by the hint below. */
    .actions button.primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--ion-color-primary-contrast);
    }
    .actions button.primary ion-icon {
      color: inherit;
    }
    .actions button.primary:hover:not(:disabled) {
      filter: brightness(1.08);
    }
    .second {
      margin-top: 0.6rem;
      padding-top: 0.6rem;
      border-top: 1px solid var(--line);
    }
    .second button.secondary {
      background: transparent;
      color: var(--ink-2);
      font-weight: 600;
      max-width: 100%;
      text-align: left;
    }
    .second button.secondary ion-icon {
      color: var(--mute);
    }
    .hint {
      margin: 0.4rem 0 0;
      color: var(--mute);
      font-size: 0.8125rem;
      line-height: 1.4;
    }
  `,
})
export class IssueList {
  readonly cards = input.required<IssueCard[]>();
  readonly cluster = input.required<ClusterConfig>();
  /** After an action ran, so the page can reload the status. */
  readonly changed = output<void>();
  /** "Roll back…" on a change before an issue: the page opens the Argo CD sheet with its rollbacks. */
  readonly rollback = output<void>();

  private readonly client = inject(AgentClient);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly modals = inject(ModalController);
  private readonly sheets = inject(ActionSheetController);
  private readonly language = inject(LanguageService);
  readonly busy = signal<string | null>(null);
  /** The issue whose "i" is open: one at a time. */
  readonly openInfo = signal<string | null>(null);
  /** What the agent offers for logs, asked once per cluster; null from older agents. */
  readonly logFeatures = signal<LogFeatures | null>(null);
  /** Links into Grafana Explore per issue id, where Grafana is known and the issue names pods. */
  readonly explore = computed<Record<string, string | null>>(() => {
    const features = this.logFeatures();
    return Object.fromEntries(this.cards().map((c) => [c.issue.id, exploreUrl(features, c.issue)]));
  });

  constructor() {
    effect(() => {
      const cluster = this.cluster();
      void this.client.logFeatures(cluster).then((f) => this.logFeatures.set(f));
    });
  }

  toggleInfo(item: IssueCard): void {
    this.openInfo.update((id) => (id === item.issue.id ? null : item.issue.id));
  }

  /** Logs of the pods the issue names, from shortly before the problem, with search. */
  async openLogs(item: IssueCard): Promise<void> {
    const modal = await this.modals.create({
      component: LogsModal,
      componentProps: {
        cluster: this.cluster(),
        mode: 'context',
        issueId: item.issue.id,
        title: item.issue.title,
      },
    });
    await modal.present();
  }

  async run(item: IssueCard, button: ActionButton): Promise<void> {
    if (button.type === 'logs') {
      const modal = await this.modals.create({
        component: LogsModal,
        componentProps: {
          cluster: this.cluster(),
          issueId: item.issue.id,
          index: button.index,
          title: item.issue.title,
        },
      });
      await modal.present();
      return;
    }
    let options: SyncOptions | undefined;
    if (button.sync) {
      const chosen = await confirmSync(
        { modals: this.modals, alerts: this.alerts, tr: this.language.translator() },
        button.sync.app,
        button.sync.offer,
        button.label,
      );
      if (!chosen) {
        return;
      }
      options = Object.keys(chosen).length > 0 ? chosen : undefined;
    } else if (button.confirm && !(await this.confirm(button))) {
      return;
    }
    this.busy.set(item.issue.id + button.type + button.index);
    try {
      const { done } = await this.client.runAction(
        this.cluster(),
        item.issue.id,
        button.type,
        button.index,
        options,
      );
      await this.toast(done, 'success');
    } catch (err) {
      await this.toast(describeError(err, this.language.translator()), 'danger');
    } finally {
      this.busy.set(null);
      this.changed.emit();
    }
  }

  /** Asks for how long, then silences: for a maintenance window or a known slow backup. */
  async silence(item: IssueCard): Promise<void> {
    const tr = this.language.translator();
    const sheet = await this.sheets.create({
      header: tr.t('issues.silenceHeader'),
      subHeader: tr.t('issues.silenceText'),
      buttons: [
        ...SILENCE_CHOICES.map((c) => ({ text: tr.t(c.label), data: c.hours })),
        { text: tr.t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss<number>();
    if (typeof data !== 'number') {
      return;
    }
    await this.busyWhile(item.issue.id + 'silence', async () => {
      await this.client.silence(this.cluster(), item.issue.id, data);
      await this.toast(this.language.translator().t('issues.silenced'), 'success');
    });
  }

  /** Asks for how long and, optionally, why; then marks the advisory as not applicable on this component. */
  async accept(item: IssueCard, advisory: string): Promise<void> {
    const component = item.acceptComponent;
    if (!component) {
      return;
    }
    const tr = this.language.translator();
    const sheet = await this.sheets.create({
      header: tr.t('issues.acceptHeader', { id: advisory }),
      subHeader: tr.t('issues.acceptText'),
      buttons: [
        ...ACCEPT_CHOICES.map((c) => ({ text: tr.t(c.label), data: c.days })),
        { text: tr.t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data: days } = await sheet.onDidDismiss<number>();
    if (typeof days !== 'number') {
      return;
    }
    const alert = await this.alerts.create({
      header: tr.t('issues.acceptReasonHeader'),
      inputs: [
        {
          name: 'reason',
          type: 'text',
          placeholder: tr.t('issues.acceptReasonPlaceholder'),
          attributes: { maxlength: 200 },
        },
      ],
      buttons: [
        { text: tr.t('common.cancel'), role: 'cancel' },
        { text: tr.t('issues.acceptConfirm'), role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values?: { reason?: string } }>();
    if (role !== 'confirm') {
      return;
    }
    const reason = data?.values?.reason?.trim() || undefined;
    await this.busyWhile(item.issue.id + 'accept' + advisory, async () => {
      await this.client.acceptAdvisory(this.cluster(), component, advisory, days, reason);
      await this.toast(this.language.translator().t('issues.accepted'), 'success');
    });
  }

  /**
   * What a switched-off action would do and how to switch it on: in the app with one tap,
   * or, locked in the deployment, the Helm values line to copy.
   */
  async explain(hint: UnavailableHint): Promise<void> {
    const tr = this.language.translator();
    const alert = await this.alerts.create({
      header: hint.label,
      subHeader: hint.reason,
      message: `${hint.description} ${hint.canSwitchOn ? tr.t('issues.offText') : (hint.howTo ?? '')}`,
      buttons: [
        { text: tr.t('common.close'), role: 'cancel' },
        ...(hint.canSwitchOn
          ? [{ text: tr.t('issues.switchOn'), role: 'confirm' }]
          : hint.helm
            ? [{ text: tr.t('issues.copyLine'), role: 'copy' }]
            : []),
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role === 'copy' && hint.helm) {
      const ok = await copyText(hint.helm);
      await this.toast(tr.t(ok ? 'common.copied' : 'issues.copyFailed'), ok ? 'success' : 'danger');
    } else if (role === 'confirm') {
      await this.busyWhile('switch' + hint.type, async () => {
        await this.client.changeSettings(this.cluster(), { actions: { [hint.type]: true } });
        await this.toast(tr.t('issues.switchedOn'), 'success');
      });
    }
  }

  async unsilence(item: IssueCard): Promise<void> {
    await this.busyWhile(item.issue.id + 'unsilence', async () => {
      await this.client.unsilence(this.cluster(), item.issue.id);
      await this.toast(this.language.translator().t('issues.unsilenced'), 'success');
    });
  }

  private async busyWhile(key: string, work: () => Promise<void>): Promise<void> {
    this.busy.set(key);
    try {
      await work();
    } catch (err) {
      await this.toast(describeError(err, this.language.translator()), 'danger');
    } finally {
      this.busy.set(null);
      this.changed.emit();
    }
  }

  private async confirm(button: ActionButton): Promise<boolean> {
    const alert = await this.alerts.create({
      header: button.label,
      message: button.confirm ?? '',
      buttons: [
        { text: this.language.translator().t('common.cancel'), role: 'cancel' },
        { text: button.label, role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'confirm';
  }

  private async toast(message: string, color: 'success' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 3500, position: 'bottom' });
    await toast.present();
  }
}
