import { DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';

import { LanguageService } from '../i18n/language.service';
import { ClusterConfig, Snapshot } from './agent.model';
import { AgentClient, describeError, isTransient } from './agent-client.service';
import { ClusterStore } from './cluster-store.service';
import { adoptedRelay, RELAY_INFO_EVERY_MS } from './relay-route';

export interface ClusterState {
  snapshot: Snapshot | null;
  error: string | null;
  loading: boolean;
}

const POLL_MS = 30_000;
/**
 * Quiet retries after a transient failure before the cluster is shown as
 * unreachable: a rolling update of the agent or a dropped relay connection
 * is over within seconds, and must not flash "offline".
 */
export const QUIET_RETRY_MS = [1500, 3000, 6000];
const EMPTY: ClusterState = { snapshot: null, error: null, loading: false };

/**
 * The last answer of every agent. Polls while the app is in the foreground;
 * in the background push (ntfy) takes over.
 */
@Injectable({ providedIn: 'root' })
export class StatusStore {
  private readonly client = inject(AgentClient);
  private readonly clusters = inject(ClusterStore);
  private readonly language = inject(LanguageService);
  private readonly state = signal<Record<string, ClusterState>>({});
  readonly states = this.state.asReadonly();
  private timer?: ReturnType<typeof setInterval>;
  /** The pages that want polling. A page entering starts before the one it covers has stopped. */
  private readonly watchers = new Set<object>();
  /** The question under way per cluster, joined by whoever asks the same meanwhile. */
  private readonly asking = new Map<string, { what: string; done: Promise<void> }>();
  /** Numbers every question, so an answer that arrives after a newer one is dropped. */
  private asked = 0;
  private readonly latest = new Map<string, number>();
  private readonly applied = new Map<string, number>();
  /** When each cluster was last asked for its relay (see learnRelay). */
  private readonly relayAsked = new Map<string, number>();

  constructor() {
    // The agent writes its texts in the language the app asks for: ask again when it changes.
    let lang = this.language.lang();
    effect(() => {
      if (this.language.lang() !== lang) {
        lang = this.language.lang();
        void this.refreshAll();
      }
    });
    const onVisibility = () => (document.hidden ? this.halt() : this.poll());
    document.addEventListener('visibilitychange', onVisibility);
    const resume = App.addListener('resume', () => this.poll()).catch(() => undefined);
    const pause = App.addListener('pause', () => this.halt()).catch(() => undefined);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisibility);
      void resume.then((h) => h?.remove());
      void pause.then((h) => h?.remove());
      this.halt();
    });
  }

  /** Polls while at least one page watches. */
  start(page: object): void {
    this.watchers.add(page);
    this.poll();
  }

  stop(page: object): void {
    this.watchers.delete(page);
    if (this.watchers.size === 0) {
      this.halt();
    }
  }

  private poll(): void {
    this.halt();
    void this.refreshAll();
    if (this.watchers.size > 0) {
      this.timer = setInterval(() => void this.refreshAll(), POLL_MS);
    }
  }

  private halt(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Asks every agent; one that does not answer holds up only itself. */
  async refreshAll(force = false): Promise<void> {
    await this.clusters.loaded;
    await Promise.all(this.clusters.clusters().map((c) => this.refresh(c, force)));
  }

  /**
   * Asks one agent. The same question already under way is joined rather than
   * asked again (a resume and the widget's refresh button arrive together);
   * `force` always asks, for checks run now instead of the last run's answer.
   */
  refresh(cluster: ClusterConfig, force = false): Promise<void> {
    const { url, relayUrl, relayOff, deviceKey } = cluster;
    const what = JSON.stringify([url, relayUrl, relayOff, deviceKey, this.language.lang()]);
    const running = this.asking.get(cluster.id);
    if (!force && running?.what === what) {
      return running.done;
    }
    const done = this.ask(cluster, force);
    if (!force) {
      const entry = { what, done };
      this.asking.set(cluster.id, entry);
      void done.finally(() => {
        if (this.asking.get(cluster.id) === entry) {
          this.asking.delete(cluster.id);
        }
      });
    }
    return done;
  }

  private async ask(cluster: ClusterConfig, force: boolean): Promise<void> {
    const n = ++this.asked;
    this.latest.set(cluster.id, n);
    this.patch(cluster.id, { loading: true });
    const answered = (change: Pick<ClusterState, 'error'> & Partial<ClusterState>) => {
      // A question asked later has its answer already, or the cluster was removed meanwhile.
      if (n <= (this.applied.get(cluster.id) ?? 0)) {
        return;
      }
      this.applied.set(cluster.id, n);
      this.patch(cluster.id, { ...change, loading: this.latest.get(cluster.id) !== n });
    };
    for (let attempt = 0; ; attempt++) {
      try {
        const snapshot = await this.client.status(cluster, force);
        answered({ snapshot, error: null });
        void this.learnRelay(cluster);
        return;
      } catch (err) {
        if (attempt < QUIET_RETRY_MS.length && isTransient(err)) {
          // The last snapshot and its state stay as they are meanwhile.
          await new Promise((resolve) => setTimeout(resolve, QUIET_RETRY_MS[attempt]));
          continue;
        }
        // Keep the last snapshot: it is still the best we know, shown as stale.
        answered({ error: describeError(err, this.language.translator()) });
        return;
      }
    }
  }

  /**
   * A relay switched on (or off) at the agent after pairing reaches the app
   * here: the agent names it in its sealed /info, asked at most once an hour
   * per cluster after a good status. Failures are ignored; the next round asks again.
   */
  private async learnRelay(cluster: ClusterConfig): Promise<void> {
    const now = Date.now();
    if (
      cluster.demo ||
      now - (this.relayAsked.get(cluster.id) ?? -Infinity) < RELAY_INFO_EVERY_MS
    ) {
      return;
    }
    this.relayAsked.set(cluster.id, now);
    try {
      const info = await this.client.info(cluster);
      const current = this.clusters.find(cluster.id);
      const change = current ? adoptedRelay(current, info) : null;
      if (change) {
        await this.clusters.update(cluster.id, change);
      }
    } catch {
      // not now
    }
  }

  forget(id: string): void {
    const { [id]: _, ...rest } = this.state();
    this.state.set(rest);
    this.asking.delete(id);
    this.applied.set(id, this.asked);
  }

  private patch(id: string, change: Partial<ClusterState>): void {
    const current = this.state()[id] ?? EMPTY;
    this.state.set({ ...this.state(), [id]: { ...current, ...change } });
  }
}
