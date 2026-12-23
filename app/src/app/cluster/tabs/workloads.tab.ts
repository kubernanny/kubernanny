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
  AlertController,
  IonIcon,
  IonSpinner,
  ModalController,
  ToastController,
} from '@ionic/angular/standalone';
import { TranslocoDirective } from '@jsverse/transloco';

import {
  ClusterConfig,
  Rightsizing,
  Termination,
  Tone,
  WorkloadView,
} from '../../core/agent.model';
import { AgentClient, describeError } from '../../core/agent-client.service';
import { Loadable } from '../../core/cluster-data.store';
import { age, bytes, cores, relativeTime } from '../../core/format';
import { copyText } from '../../core/share';
import { LanguageService } from '../../i18n/language.service';
import { Translator } from '../../i18n/translator';
import { LogsModal } from '../../ui/logs-modal';
import { ResourceBar, ResourceInput } from '../../ui/resource-bar';
import { SyncTarget } from '../cluster-view';
import { confirmSync } from '../sync-options-sheet';

export type WorkloadFilter = 'all' | 'problems' | 'restarts' | 'pending';

export interface WorkloadRow {
  key: string;
  w: WorkloadView;
  tone: Tone;
  readyText: string;
  usage: string;
  detail: string;
  /** "last 2 h ago: OOMKilled at the limit of 512 MiB", when it restarted; `oom` tints it. */
  restart: { text: string; oom: boolean } | null;
  /** CPU and RAM: use against requests and limits. */
  resources: { label: string; bar: ResourceInput }[];
  /** "Revision 14, rolled out 1 day ago" (and how far a rollout got); null without pods. */
  revision: { text: string; rollout: string | null } | null;
  /** The Argo CD app that manages it: name, state, last sync, revision; null when none does. */
  argo: { app: string; state: string; tone: Tone; meta: string; sync: SyncTarget | null } | null;
  /** A sync is waiting: a pill on the closed row too. */
  pendingSync: boolean;
  pods: {
    /** Without the workload's name in front: "7dfcf785c4-dvjnn". */
    short: string;
    name: string;
    tone: Tone;
    /** "Running, rke2-node-4, running for 2 days". */
    text: string;
    restarts: number;
    restartsText: string;
    containers: { name: string; text: string; oom: boolean }[];
  }[];
  /** "Image" or "Images". */
  imagesTitle: string;
}

export interface SizingView {
  /** "7 days: at most 180 MiB, CPU p95 31 m" */
  week: string;
  suggestions: { label: string; why: string; tone: Tone }[];
  helm: string | null;
}

/** The rightsizing rows as the workload card shows them, by `<ns>/<kind>/<name>`. */
export function sizingViews(r: Rightsizing | null, tr: Translator): Record<string, SizingView> {
  const out: Record<string, SizingView> = {};
  for (const row of r?.rows ?? []) {
    out[`${row.namespace}/${row.kind}/${row.name}`] = {
      week: tr.t('rightsizing.week', {
        mem: bytes(row.memPeak, tr.lang),
        cpu: (row.cpuP95Milli / 1000).toLocaleString(tr.lang === 'de' ? 'de-DE' : 'en-GB', {
          maximumFractionDigits: 3,
        }),
      }),
      suggestions: row.suggestions.map((s) => ({
        label: tr.t(
          s.what === 'memRequest'
            ? 'rightsizing.memRequest'
            : s.what === 'memLimit'
              ? 'rightsizing.memLimit'
              : 'rightsizing.cpuRequest',
          { from: s.from, to: s.to },
        ),
        why: s.why,
        tone: (s.what === 'memLimit' ? 'warning' : 'muted') as Tone,
      })),
      helm: row.helm,
    };
  }
  return out;
}

/** A pod's name without its workload's name in front, when it starts with it. */
export function shortPodName(pod: string, workload: string): string {
  return pod.startsWith(`${workload}-`) && pod.length > workload.length + 1
    ? pod.slice(workload.length + 1)
    : pod;
}

function revisionText(w: WorkloadView, now: Date, tr: Translator): WorkloadRow['revision'] {
  const r = w.revision;
  if (!r || (!r.number && !r.since)) {
    return null;
  }
  const text = [
    r.number ? tr.t('workloads.revisionNumber', { n: r.number }) : null,
    r.since ? tr.t('workloads.rolledOut', { when: relativeTime(r.since, now, tr.lang) }) : null,
  ]
    .filter(Boolean)
    .join(', ');
  return {
    text,
    rollout:
      r.current < r.total
        ? tr.t('workloads.rollingOut', { current: r.current, total: r.total })
        : null,
  };
}

function argoRow(
  w: WorkloadView,
  now: Date,
  tr: Translator,
  targets: Record<string, SyncTarget>,
): WorkloadRow['argo'] {
  const a = w.argocd;
  if (!a) {
    return null;
  }
  const failed = a.lastSyncPhase === 'Failed' || a.lastSyncPhase === 'Error';
  const meta = [
    a.lastSyncAt
      ? tr.t(failed ? 'workloads.argoLastSyncFailed' : 'workloads.argoLastSync', {
          when: relativeTime(a.lastSyncAt, now, tr.lang),
        })
      : null,
    a.revision ? tr.t('workloads.argoRevision', { rev: a.revision }) : null,
  ]
    .filter(Boolean)
    .join(', ');
  return {
    app: a.app,
    state: tr.t(
      a.sync === 'Synced'
        ? 'workloads.argoSynced'
        : a.automated
          ? 'workloads.argoDrift'
          : 'workloads.argoPending',
    ),
    tone: a.sync === 'Synced' ? (failed ? 'warning' : 'ok') : a.automated ? 'warning' : 'muted',
    meta,
    // Only while a change waits and the agent offers the sync (argocd-sync on, nothing running).
    sync: a.pending ? (targets[`${a.namespace}/${a.app}`] ?? null) : null,
  };
}

/** Why a container's last run ended, and when: "OOMKilled at the limit of 512 MiB, exit code 137, 2 h ago". */
export function terminationText(term: Termination, now: Date, tr: Translator): string {
  const lang = tr.lang;
  const parts: string[] = [];
  if (term.reason === 'OOMKilled') {
    parts.push(
      term.memLimit
        ? tr.t('workloads.oomLimit', { limit: bytes(term.memLimit, lang) })
        : tr.t('workloads.oomNoLimit'),
    );
  } else if (term.reason) {
    parts.push(term.reason);
  }
  if (term.exitCode !== undefined && term.exitCode !== 0) {
    parts.push(tr.t('workloads.exitCode', { code: term.exitCode }));
  }
  if (term.signal) {
    parts.push(tr.t('workloads.signal', { n: term.signal }));
  }
  if (term.finishedAt) {
    parts.push(relativeTime(term.finishedAt, now, lang));
  }
  return parts.join(', ');
}

/**
 * Use against what a workload asks for: the track runs to its limit (amber
 * from 80 %, coral from 90 %), without a limit to the request or the use,
 * whichever is larger, and says how many containers set no limit.
 */
function resourceRows(w: WorkloadView, tr: Translator): WorkloadRow['resources'] {
  const r = w.resources;
  const row = (
    kind: 'cpu' | 'memory',
    used: number | null,
    request: number,
    limit: number | null,
    unlimited: number,
  ) => ({
    label: tr.t(kind === 'cpu' ? 'nodes.cpu' : 'nodes.ram'),
    bar: {
      kind,
      used,
      capacity: limit ?? Math.max(request, used ?? 0),
      requested: request,
      ...(limit ? { capacityIsLimit: true } : { limit: 0, uncapped: true }),
      withoutLimit: limit ? unlimited : 0,
    } as ResourceInput,
  });
  return [
    row('cpu', w.cpuMilli, r.cpuRequestMilli, r.cpuLimitMilli, r.cpuUnlimited),
    row('memory', w.memBytes, r.memRequest, r.memLimit, r.memUnlimited),
  ];
}

export interface NamespaceGroup {
  namespace: string;
  rows: WorkloadRow[];
  problems: number;
}

export function workloadGroups(
  list: WorkloadView[],
  query: string,
  filter: WorkloadFilter,
  now: Date,
  tr: Translator,
  targets: Record<string, SyncTarget> = {},
): NamespaceGroup[] {
  const lang = tr.lang;
  const q = query.trim().toLowerCase();
  const rows = list
    .filter(
      (w) =>
        !q ||
        `${w.namespace}/${w.name} ${w.component ?? ''} ${w.images.join(' ')}`
          .toLowerCase()
          .includes(q),
    )
    .filter((w) =>
      filter === 'problems'
        ? w.health !== 'ok'
        : filter === 'restarts'
          ? w.restarts > 0
          : filter === 'pending'
            ? w.argocd?.pending === true
            : true,
    )
    .map((w) => ({
      key: `${w.namespace}/${w.kind}/${w.name}`,
      w,
      tone: w.health as Tone,
      readyText: `${w.ready}/${w.desired}`,
      usage:
        w.cpuMilli === null
          ? ''
          : tr.t('workloads.cpu', {
              cores: cores(w.cpuMilli, lang),
              memory: bytes(w.memBytes, lang),
            }),
      detail: [
        w.kind,
        w.component,
        w.restarts > 0 ? tr.n('workloads.restarts', w.restarts) : null,
        // When the running revision came out says more than when the workload was first created.
        w.revision?.since
          ? tr.t('workloads.rolledOut', { when: relativeTime(w.revision.since, now, lang) })
          : w.createdAt
            ? age(w.createdAt, now, lang)
            : null,
      ]
        .filter(Boolean)
        .join(', '),
      restart:
        w.restarts > 0 && w.lastRestart
          ? {
              text: tr.t('workloads.lastRestart', { why: terminationText(w.lastRestart, now, tr) }),
              oom: w.lastRestart.reason === 'OOMKilled',
            }
          : null,
      resources: resourceRows(w, tr),
      revision: revisionText(w, now, tr),
      argo: argoRow(w, now, tr, targets),
      pendingSync: w.argocd?.pending === true,
      imagesTitle: tr.n('workloads.sectionImages', w.images.length),
      pods: w.pods.map((p) => ({
        short: shortPodName(p.name, w.name),
        name: p.name,
        tone: (p.ready ? 'ok' : p.phase === 'Pending' ? 'warning' : 'critical') as Tone,
        text: [
          p.phase,
          p.node,
          p.startedAt ? tr.t('workloads.podStarted', { age: age(p.startedAt, now, lang) }) : null,
        ]
          .filter(Boolean)
          .join(', '),
        restarts: p.restarts,
        restartsText: tr.n('workloads.restarts', p.restarts),
        containers: (p.containers ?? [])
          .filter((c) => c.restarts > 0 || c.waiting || !c.ready)
          .map((c) => ({
            name: c.name,
            text: [
              c.waiting,
              c.restarts > 0 ? tr.n('workloads.restarts', c.restarts) : null,
              c.lastTermination ? terminationText(c.lastTermination, now, tr) : null,
            ]
              .filter(Boolean)
              .join(', '),
            oom: c.lastTermination?.reason === 'OOMKilled',
          })),
      })),
    }));
  const byNs = new Map<string, WorkloadRow[]>();
  for (const r of rows) {
    byNs.set(r.w.namespace, [...(byNs.get(r.w.namespace) ?? []), r]);
  }
  return [...byNs.entries()]
    .map(([namespace, items]) => ({
      namespace,
      rows: items,
      problems: items.filter((r) => r.tone !== 'ok').length,
    }))
    .sort((a, b) => b.problems - a.problems || a.namespace.localeCompare(b.namespace));
}

@Component({
  selector: 'app-workloads-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, IonIcon, IonSpinner, ResourceBar],
  template: `
    <ng-container *transloco="let t">
      <div class="tools">
        <label class="search">
          <ion-icon name="search-outline" aria-hidden="true" />
          <input
            type="search"
            [placeholder]="t('workloads.search')"
            [value]="query()"
            (input)="query.set($any($event.target).value)"
            [attr.aria-label]="t('workloads.searchLabel')"
          />
        </label>
        <div class="filters" role="group" [attr.aria-label]="t('workloads.filter')">
          @for (f of filters(); track f.id) {
            <button
              type="button"
              [class.on]="filter() === f.id"
              [attr.aria-pressed]="filter() === f.id"
              (click)="filter.set(f.id)"
            >
              {{ f.label }}
            </button>
          }
        </div>
      </div>

      @if (workloads().loading && !workloads().value) {
        <div class="page-spinner"><ion-spinner /></div>
      }
      <p class="muted count">{{ total() }}</p>

      @for (g of groups(); track g.namespace) {
        <section>
          <h2>
            {{ g.namespace }}
            @if (g.problems > 0) {
              <span class="pill tone-warning">{{
                t('workloads.withProblems', { count: g.problems })
              }}</span>
            }
          </h2>
          <ul>
            @for (r of g.rows; track r.key) {
              <li [class]="'tone-' + r.tone">
                <button
                  type="button"
                  class="row"
                  [attr.aria-expanded]="open() === r.key"
                  (click)="toggle(r.key)"
                >
                  <span class="ready pill">{{ r.readyText }}</span>
                  <span class="main">
                    <strong>{{ r.w.name }}</strong>
                    <span class="muted">{{ r.detail }}</span>
                    @if (r.pendingSync) {
                      <span class="pill tone-muted sync">{{ t('workloads.pendingSync') }}</span>
                    }
                    @if (r.restart; as rs) {
                      <span class="restart" [class.oom]="rs.oom">{{ rs.text }}</span>
                    }
                  </span>
                  <span class="usage muted">{{ r.usage }}</span>
                  <ion-icon
                    [name]="open() === r.key ? 'chevron-down' : 'chevron-forward'"
                    aria-hidden="true"
                  />
                </button>
                @if (open() === r.key) {
                  <div class="detail">
                    @if (browse()) {
                      <button type="button" class="logs" (click)="openLogs(r)">
                        <ion-icon name="document-text-outline" aria-hidden="true" />
                        {{ t('logs.browse') }}
                      </button>
                    }
                    <div class="part">
                      <h3>{{ r.imagesTitle }}</h3>
                      @for (img of r.w.images; track img) {
                        <code>{{ img }}</code>
                      }
                    </div>
                    @if (r.revision; as rev) {
                      <div class="part">
                        <h3>{{ t('workloads.sectionRevision') }}</h3>
                        <p>{{ rev.text }}</p>
                        @if (rev.rollout) {
                          <p class="warn">{{ rev.rollout }}</p>
                        }
                      </div>
                    }
                    @if (r.argo; as a) {
                      <div class="part">
                        <h3>{{ t('workloads.sectionArgo') }}</h3>
                        <p class="argo">
                          <span>{{ a.app }}</span>
                          <span [class]="'pill tone-' + a.tone">{{ a.state }}</span>
                        </p>
                        @if (a.meta) {
                          <p class="muted">{{ a.meta }}</p>
                        }
                        @if (a.sync; as target) {
                          <button
                            type="button"
                            class="logs sync-now"
                            [disabled]="syncing() !== null"
                            (click)="sync(target)"
                          >
                            @if (syncing() === target.id) {
                              <ion-spinner name="crescent" />
                            } @else {
                              <ion-icon name="sync-outline" aria-hidden="true" />
                            }
                            {{ t('pendingSync.sync') }}
                          </button>
                        }
                      </div>
                    }
                    @if (r.resources.length > 0) {
                      <div class="part res">
                        <h3>{{ t('workloads.sectionResources') }}</h3>
                        @for (x of r.resources; track x.label) {
                          <app-resource-bar [resource]="x.bar" [label]="x.label" [compact]="true" />
                        }
                        @if (sizing()[r.key]; as sz) {
                          <div class="sizing">
                            <p class="week">{{ sz.week }}</p>
                            @for (s of sz.suggestions; track s.label) {
                              <p [class]="'suggest tone-' + s.tone">
                                <strong>{{ s.label }}</strong> {{ s.why }}
                              </p>
                            }
                            @if (sz.helm) {
                              <pre>{{ sz.helm }}</pre>
                              <button type="button" class="logs" (click)="copy(sz.helm)">
                                <ion-icon name="copy-outline" aria-hidden="true" />
                                {{ t('rightsizing.copy') }}
                              </button>
                            }
                          </div>
                        }
                      </div>
                    }
                    <div class="part">
                      <h3>{{ t('workloads.sectionPods', { count: r.pods.length }) }}</h3>
                      <ul class="pods">
                        @for (p of r.pods; track p.name) {
                          <li [class]="'tone-' + p.tone">
                            <div class="pod-head">
                              <span class="dot" aria-hidden="true"></span>
                              <span class="pod-name" [title]="p.name">{{ p.short }}</span>
                              @if (p.restarts > 0) {
                                <span class="pill tone-warning">{{ p.restartsText }}</span>
                              }
                            </div>
                            <span class="muted pod-meta">{{ p.text }}</span>
                            @for (c of p.containers; track c.name) {
                              <span class="container" [class.oom]="c.oom"
                                >{{ c.name }}: {{ c.text }}</span
                              >
                            }
                          </li>
                        } @empty {
                          <li class="muted">{{ t('workloads.noPods') }}</li>
                        }
                      </ul>
                    </div>
                  </div>
                }
              </li>
            }
          </ul>
        </section>
      } @empty {
        @if (workloads().value) {
          <p class="muted">{{ t('workloads.nothingFound') }}</p>
        }
      }
    </ng-container>
  `,
  styles: `
    .tools {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      align-items: center;
      margin-bottom: 0.75rem;
    }
    .search {
      flex: 1 1 min(16rem, 100%);
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      background: var(--surface);
      border-radius: 999px;
      padding: 0 0.9rem;
      color: var(--mute);
    }
    .search input {
      flex: 1;
      min-width: 0;
      border: 0;
      background: transparent;
      color: var(--ink);
      font: inherit;
      padding: 0.65rem 0;
      outline: none;
    }
    /* With large text the choices go over two lines instead of past the screen. */
    .filters {
      display: inline-flex;
      flex-wrap: wrap;
      background: var(--surface);
      border-radius: 1.4rem;
      padding: 3px;
    }
    .filters button {
      border: 0;
      background: transparent;
      color: var(--mute);
      font: inherit;
      font-size: 0.8125rem;
      font-weight: 600;
      padding: 0.35rem 0.8rem;
      border-radius: 999px;
      cursor: pointer;
    }
    .filters button.on {
      background: var(--raise);
      color: var(--ink);
    }
    .count {
      font-size: 0.8125rem;
      margin: 0 0 1rem;
    }
    section {
      margin-bottom: 1.5rem;
    }
    h2 {
      font-size: 1.05rem;
      font-weight: 650;
      margin-bottom: 0.5rem;
      display: flex;
      gap: 0.6rem;
      align-items: center;
      flex-wrap: wrap;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    section > ul {
      background: var(--surface);
      border-radius: var(--radius-l);
      overflow: hidden;
    }
    section > ul > li + li {
      border-top: 1px solid var(--line);
    }
    .row {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.8rem;
      padding: 0.7rem 0.9rem;
      border: 0;
      background: transparent;
      color: var(--ink);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .ready {
      min-width: 3.2rem;
      justify-content: center;
    }
    .main {
      flex: 1;
      min-width: 0;
      display: grid;
    }
    .main strong {
      overflow-wrap: anywhere;
    }
    .main .muted {
      font-size: 0.8125rem;
    }
    .usage {
      font-size: 0.8125rem;
      text-align: right;
    }
    @media (max-width: 560px) {
      .usage {
        display: none;
      }
    }
    .detail {
      padding: 0 0.9rem 0.9rem;
      display: grid;
      gap: 0;
    }
    .part {
      display: grid;
      gap: 0.3rem;
      padding: 0.7rem 0;
      border-top: 1px solid var(--line);
      font-size: 0.875rem;
    }
    .part h3 {
      margin: 0;
      color: var(--mute);
      font-size: 0.75rem;
      font-weight: 650;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .part p {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .part p.warn {
      color: var(--warn);
    }
    .argo {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .pill.sync {
      justify-self: start;
      margin-top: 0.2rem;
    }
    .pod-head {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-width: 0;
      flex-basis: 100%;
    }
    .pod-name {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.8125rem;
      overflow-wrap: anywhere;
      min-width: 0;
    }
    .pod-meta {
      flex-basis: 100%;
      padding-left: 1rem;
    }
    code {
      font-size: 0.75rem;
      color: var(--ink-2);
      overflow-wrap: anywhere;
    }
    .pods li {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      flex-wrap: wrap;
      font-size: 0.8125rem;
      padding: 0.2rem 0;
    }
    .restart {
      font-size: 0.8125rem;
      color: var(--ink-2);
      overflow-wrap: anywhere;
    }
    .oom {
      color: var(--warn);
      font-weight: 600;
    }
    .res {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
      gap: 0.6rem 1rem;
      margin: 0.3rem 0;
      font-size: 0.8125rem;
    }
    .container {
      flex-basis: 100%;
      padding-left: 1rem;
      color: var(--ink-2);
      overflow-wrap: anywhere;
    }
    .container.oom {
      color: var(--warn);
    }
    button.logs {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      margin: 0 0 0.5rem;
      padding: 0.45rem 0.8rem;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--raise);
      color: var(--ink);
      font: inherit;
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
    }
    button.logs ion-icon {
      color: var(--accent);
    }
    .sizing {
      display: grid;
      gap: 0.35rem;
      margin-top: 0.4rem;
      font-size: 0.8125rem;
    }
    .sizing p {
      line-height: 1.4;
    }
    .sizing .week {
      color: var(--mute);
    }
    .sizing .suggest.tone-warning strong {
      color: var(--warn);
    }
    .sizing pre {
      margin: 0.2rem 0 0;
      padding: 0.5rem 0.7rem;
      border-radius: var(--radius-s);
      background: var(--raise);
      font-size: 0.75rem;
      overflow-x: auto;
    }
    .sizing button {
      justify-self: start;
    }
    button.sync-now {
      justify-self: start;
      margin: 0.2rem 0 0;
    }
    button:disabled {
      opacity: 0.55;
    }
    button.sync-now ion-spinner {
      width: 1rem;
      height: 1rem;
    }
    .dot {
      width: 0.5rem;
      height: 0.5rem;
      border-radius: 50%;
      background: var(--tone);
      flex: none;
    }
  `,
})
export class WorkloadsTab {
  readonly workloads = input.required<Loadable<WorkloadView[]>>();
  readonly now = input.required<Date>();
  /** For logs of a workload (Helm logs.browse); without it, or with browsing off, no logs button. */
  readonly cluster = input<ClusterConfig | null>(null);
  /** Apps the agent offers a sync for, by `<namespace>/<app>` (cluster-view.ts). */
  readonly syncTargets = input<Record<string, SyncTarget>>({});
  /** After a sync, so the page reloads the status. */
  readonly changed = output<void>();
  readonly syncing = signal<string | null>(null);
  private readonly rightsizing = signal<Rightsizing | null>(null);
  /** Seven days of use against requests and limits, per workload key, where the agent has Prometheus. */
  readonly sizing = computed<Record<string, SizingView>>(() =>
    sizingViews(this.rightsizing(), this.language.translator()),
  );
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  readonly browse = signal(false);
  private readonly client = inject(AgentClient);
  private readonly modals = inject(ModalController);

  constructor() {
    effect(() => {
      const cluster = this.cluster();
      this.browse.set(false);
      if (cluster) {
        void this.client.logFeatures(cluster).then((f) => this.browse.set(f?.browse === true));
        void this.client.rightsizing(cluster).then((r) => this.rightsizing.set(r));
      }
    });
  }

  /** The same sync as "Ready to sync": confirmed with its options, run under the agent's own id. */
  async sync(target: SyncTarget): Promise<void> {
    const cluster = this.cluster();
    if (!cluster) {
      return;
    }
    const tr = this.language.translator();
    const chosen = await confirmSync(
      { modals: this.modals, alerts: this.alerts, tr },
      target.app,
      target.offer,
      tr.t('pendingSync.sync'),
    );
    if (!chosen) {
      return;
    }
    this.syncing.set(target.id);
    try {
      const { done } = await this.client.runAction(
        cluster,
        target.id,
        'argocd-sync',
        0,
        Object.keys(chosen).length > 0 ? chosen : undefined,
      );
      await (
        await this.toasts.create({
          message: done,
          color: 'success',
          duration: 3500,
          position: 'bottom',
        })
      ).present();
    } catch (err) {
      await (
        await this.toasts.create({
          message: describeError(err, tr),
          color: 'danger',
          duration: 3500,
          position: 'bottom',
        })
      ).present();
    } finally {
      this.syncing.set(null);
      this.changed.emit();
    }
  }

  async copy(text: string): Promise<void> {
    const ok = await copyText(text);
    const toast = await this.toasts.create({
      message: this.language.translator().t(ok ? 'common.copied' : 'issues.copyFailed'),
      duration: 2000,
      position: 'bottom',
    });
    await toast.present();
  }

  async openLogs(row: WorkloadRow): Promise<void> {
    const cluster = this.cluster();
    if (!cluster) {
      return;
    }
    const modal = await this.modals.create({
      component: LogsModal,
      componentProps: {
        cluster,
        mode: 'search',
        target: { namespace: row.w.namespace, kind: row.w.kind, name: row.w.name },
        title: this.language.translator().t('logs.browseTitle', { name: row.w.name }),
      },
    });
    await modal.present();
  }
  readonly query = signal('');
  readonly filter = signal<WorkloadFilter>('all');
  readonly open = signal<string | null>(null);
  private readonly language = inject(LanguageService);
  readonly filters = computed<{ id: WorkloadFilter; label: string }[]>(() => {
    const tr = this.language.translator();
    return [
      { id: 'all', label: tr.t('workloads.all') },
      { id: 'problems', label: tr.t('workloads.problems') },
      { id: 'restarts', label: tr.t('workloads.withRestarts') },
      // Only where Argo CD manages something.
      ...((this.workloads().value ?? []).some((w) => w.argocd)
        ? [{ id: 'pending' as const, label: tr.t('workloads.pendingSync') }]
        : []),
    ];
  });

  readonly groups = computed(() =>
    workloadGroups(
      this.workloads().value ?? [],
      this.query(),
      this.filter(),
      this.now(),
      this.language.translator(),
      this.syncTargets(),
    ),
  );
  readonly total = computed(() => {
    const shown = this.groups().reduce((s, g) => s + g.rows.length, 0);
    const all = this.workloads().value?.length ?? 0;
    const tr = this.language.translator();
    return shown === all
      ? tr.n('workloads.total', all)
      : tr.t('workloads.shown', { shown, count: all });
  });

  toggle(key: string): void {
    this.open.set(this.open() === key ? null : key);
  }
}
