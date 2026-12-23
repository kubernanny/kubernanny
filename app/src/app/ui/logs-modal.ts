import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import {
  ClusterConfig,
  LogLine as AgentLogLine,
  LogPage,
  LogQuery,
  Logs,
} from '../core/agent.model';
import { AgentClient, describeError } from '../core/agent-client.service';
import { TranslationKey } from '../i18n/dictionary';
import { LanguageService } from '../i18n/language.service';
import { Translator } from '../i18n/translator';

interface LogLine {
  time: string;
  text: string;
  level: 'error' | 'warn' | 'plain';
}

/** The time of a line on this device's clock, as the incident and the agent's findings show it. */
function localTime(time: string, lang: string): string {
  const at = new Date(time);
  return Number.isFinite(at.getTime())
    ? at.toLocaleTimeString(lang === 'de' ? 'de-DE' : 'en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '';
}

/** Splits "2026-…Z message" into time and text, and marks error and warning lines. */
export function parseLog(text: string, lang: string): LogLine[] {
  return text
    .split('\n')
    .filter((l) => l.length > 0)
    .map((line) => {
      const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\S*)\s(.*)$/.exec(line);
      const body = m ? m[2] : line;
      const level = /\b(error|fatal|panic|exception|failed)\b/i.test(body)
        ? 'error'
        : /\b(warn|warning)\b/i.test(body)
          ? 'warn'
          : 'plain';
      return { time: m ? localTime(m[1], lang) : '', text: body, level };
    });
}

const LOG_LINES = 300;

/** "pod-x, Container app, der Lauf vor dem letzten Absturz, letzte 300 Zeilen": where the lines come from. */
export function logSource(logs: Logs, tr: Translator): string {
  return [
    logs.pod,
    logs.container ? tr.t('logs.container', { name: logs.container }) : null,
    logs.previous ? tr.t('logs.previousRun') : null,
    tr.t('logs.lastLines', { count: LOG_LINES }),
  ]
    .filter(Boolean)
    .join(', ');
}

/** What a JSON log line says, for display: its message (or msg), else the line as it is. */
export function messageOf(text: string): string {
  const t = text.trim();
  if (t.startsWith('{')) {
    try {
      const o = JSON.parse(t) as Record<string, unknown>;
      const m = o['message'] ?? o['msg'];
      if (typeof m === 'string') {
        const context = typeof o['context'] === 'string' ? `[${o['context']}] ` : '';
        return context + m;
      }
    } catch {
      // not JSON after all
    }
  }
  return text;
}

/** An agent log line as the modal shows it: local time, the pod when there are several, the message. */
export function viewLine(
  line: AgentLogLine,
  lang: string,
  multiplePods: boolean,
): LogLine & { pod: string | null } {
  return {
    time: localTime(line.time, lang),
    text: messageOf(line.text),
    level: line.level === 'error' ? 'error' : line.level === 'warn' ? 'warn' : 'plain',
    pod: multiplePods ? line.pod : null,
  };
}

export const LOG_WINDOWS = [15, 60, 360, 1440] as const;

/** The time ranges a search offers, with their labels. */
export const WINDOW_CHOICES: readonly {
  minutes: (typeof LOG_WINDOWS)[number];
  label: TranslationKey;
}[] = [
  { minutes: 15, label: 'logs.window15' },
  { minutes: 60, label: 'logs.window60' },
  { minutes: 360, label: 'logs.window360' },
  { minutes: 1440, label: 'logs.window1440' },
];

@Component({
  selector: 'app-logs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonSpinner,
    IonSearchbar,
    IonSegment,
    IonSegmentButton,
  ],
  template: `
    <ng-container *transloco="let t">
      <ion-header>
        <ion-toolbar>
          <ion-title>{{ t('logs.title') }}</ion-title>
          <ion-buttons slot="end">
            <ion-button (click)="close()">{{ t('common.close') }}</ion-button>
          </ion-buttons>
        </ion-toolbar>
      </ion-header>
      <ion-content class="ion-padding">
        <h2 class="display">{{ title }}</h2>
        @if (mode === 'action') {
          @if (logs()) {
            <p class="muted source">{{ source() }}</p>
            <div class="log" role="log">
              @for (line of lines(); track $index) {
                <div [class]="'line ' + line.level">
                  <span class="time">{{ line.time }}</span><span class="text">{{ line.text }}</span>
                </div>
              } @empty {
                <p class="muted">{{ t('logs.empty') }}</p>
              }
            </div>
          } @else if (error(); as e) {
            <p class="error">{{ e }}</p>
          } @else {
            <div class="page-spinner"><ion-spinner /></div>
          }
        } @else {
          <ion-searchbar
            [placeholder]="t('logs.search')"
            [debounce]="400"
            [value]="query()"
            (ionInput)="search($event.detail.value ?? '')"
          />
          <ion-segment [value]="level()" (ionChange)="setLevel($event.detail.value)">
            <ion-segment-button value="all">{{ t('logs.levelAll') }}</ion-segment-button>
            <ion-segment-button value="warn">{{ t('logs.levelWarn') }}</ion-segment-button>
            <ion-segment-button value="error">{{ t('logs.levelError') }}</ion-segment-button>
          </ion-segment>
          @if (mode === 'search') {
            <ion-segment
              class="window"
              [value]="minutes()"
              (ionChange)="setWindow($event.detail.value)"
            >
              @for (w of windows; track w.minutes) {
                <ion-segment-button [value]="w.minutes">{{ t(w.label) }}</ion-segment-button>
              }
            </ion-segment>
          }
          <p class="muted source">{{ pageSource() }}</p>
          @if (error(); as e) {
            <p class="error">{{ e }}</p>
          }
          <div class="log" role="log">
            @for (line of pageLines(); track $index) {
              <div [class]="'line ' + line.level">
                <span class="time">{{ line.time }}</span><span class="text">
                  @if (line.pod) {
                    <span class="pod">{{ line.pod }}</span>
                  }
                  {{ line.text }}</span
                >
              </div>
            } @empty {
              @if (!loading()) {
                <p class="muted empty">{{ t('logs.none') }}</p>
              }
            }
          </div>
          @if (loading()) {
            <div class="page-spinner"><ion-spinner /></div>
          } @else if (more()) {
            <ion-button fill="clear" expand="block" (click)="older()">{{
              t('logs.older')
            }}</ion-button>
          }
        }
      </ion-content>
    </ng-container>
  `,
  styles: `
    h2 {
      font-size: 1.25rem;
      overflow-wrap: anywhere;
    }
    .source {
      font-size: 0.875rem;
      margin: 0.4rem 0 1rem;
    }
    .log {
      background: var(--surface);
      border-radius: var(--radius-m);
      padding: 0.75rem 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.75rem;
      line-height: 1.5;
      user-select: text;
    }
    .line {
      display: flex;
      gap: 0.75rem;
      padding: 0 0.9rem;
    }
    .line.error {
      background: var(--crit-soft);
      box-shadow: inset 3px 0 0 var(--crit);
    }
    .line.warn {
      background: var(--warn-soft);
      box-shadow: inset 3px 0 0 var(--warn);
    }
    .time {
      flex: none;
      color: var(--mute);
      min-width: 4.5em;
    }
    .text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .error {
      color: var(--crit);
    }
    ion-segment {
      margin: 0.25rem 0 0.5rem;
    }
    ion-searchbar {
      padding: 0;
      --background: var(--surface);
      --color: var(--ink);
      --placeholder-color: var(--mute);
      --placeholder-opacity: 1;
      --icon-color: var(--mute);
    }
    .pod {
      color: var(--mute);
      margin-right: 0.5em;
    }
    .empty {
      padding: 0 0.9rem;
    }
  `,
})
export class LogsModal implements OnInit {
  // Plain fields, not input(): ModalController's componentProps assigns them
  // as properties and would replace an input signal with a value.
  cluster!: ClusterConfig;
  /** `action`: the logs action of an issue (300 lines of one pod); `context`: around an issue; `search`: one workload. */
  mode: 'action' | 'context' | 'search' = 'action';
  issueId = '';
  index = 0;
  title = '';
  /** search: the workload. */
  target: { namespace: string; kind: string; name: string } | null = null;

  private readonly client = inject(AgentClient);
  private readonly modals = inject(ModalController);
  private readonly language = inject(LanguageService);
  readonly windows = WINDOW_CHOICES;
  readonly logs = signal<Logs | null>(null);
  readonly lines = signal<LogLine[]>([]);
  readonly error = signal<string | null>(null);
  readonly source = computed(() => {
    const logs = this.logs();
    return logs ? logSource(logs, this.language.translator()) : '';
  });

  // context and search
  readonly query = signal('');
  readonly level = signal<'all' | 'warn' | 'error'>('all');
  readonly minutes = signal<number>(60);
  readonly page = signal<AgentLogLine[]>([]);
  readonly more = signal(false);
  readonly loading = signal(false);
  private readonly lastPage = signal<LogPage | null>(null);
  /** Counts the requests: only the last one asked may answer, or a slow one would show under a newer filter. */
  private asked = 0;
  readonly pageLines = computed(() => {
    const lines = this.page();
    const multiple = new Set(lines.map((l) => l.pod)).size > 1;
    return lines.map((l) => viewLine(l, this.language.lang(), multiple));
  });
  readonly pageSource = computed(() => {
    const page = this.lastPage();
    const tr = this.language.translator();
    const from = page
      ? viewLine({ time: page.from, pod: '', level: 'plain', text: '' }, tr.lang, false).time
      : '';
    return [
      tr.t(page?.source === 'loki' ? 'logs.fromLoki' : 'logs.fromKubelet'),
      from ? tr.t('logs.since', { time: from }) : null,
    ]
      .filter(Boolean)
      .join(', ');
  });

  async ngOnInit(): Promise<void> {
    if (this.mode !== 'action') {
      await this.load(false);
      return;
    }
    try {
      const logs = await this.client.logs(this.cluster, this.issueId, this.index);
      this.lines.set(parseLog(logs.text, this.language.lang()));
      this.logs.set(logs);
    } catch (err) {
      this.error.set(describeError(err, this.language.translator()));
    }
  }

  search(text: string): Promise<void> {
    this.query.set(text.trim());
    return this.load(false);
  }

  setLevel(value: unknown): Promise<void> {
    this.level.set(value === 'warn' || value === 'error' ? value : 'all');
    return this.load(false);
  }

  setWindow(value: unknown): Promise<void> {
    const minutes = Number(value);
    this.minutes.set((LOG_WINDOWS as readonly number[]).includes(minutes) ? minutes : 60);
    return this.load(false);
  }

  older(): Promise<void> {
    return this.load(true);
  }

  private async load(append: boolean): Promise<void> {
    const level = this.level();
    const query: LogQuery = {
      ...(this.query() ? { q: this.query() } : {}),
      ...(level !== 'all' ? { level } : {}),
      ...(this.mode === 'search' ? { minutes: this.minutes() } : {}),
      ...(append && this.page().length > 0
        ? { before: this.page()[this.page().length - 1]!.time }
        : {}),
    };
    const n = ++this.asked;
    this.loading.set(true);
    this.error.set(null);
    try {
      const page =
        this.mode === 'search' && this.target
          ? await this.client.logSearch(this.cluster, this.target, query)
          : await this.client.logContext(this.cluster, this.issueId, query);
      if (n !== this.asked) {
        return;
      }
      this.page.set(append ? [...this.page(), ...page.lines] : page.lines);
      this.more.set(page.more);
      this.lastPage.set(page);
    } catch (err) {
      if (n !== this.asked) {
        return;
      }
      this.error.set(describeError(err, this.language.translator()));
      if (!append) {
        this.page.set([]);
      }
      this.more.set(false);
    } finally {
      if (n === this.asked) {
        this.loading.set(false);
      }
    }
  }

  close(): Promise<boolean> {
    return this.modals.dismiss();
  }
}
