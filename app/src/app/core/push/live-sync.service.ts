import { effect, inject, Injectable } from '@angular/core';

import { ClusterConfig } from '../agent.model';
import { ClusterStore } from '../cluster-store.service';
import { ClusterState, StatusStore } from '../status-store.service';
import { PushNative } from './push-native';

/** What the iPhone's Live Activity needs of one cluster (LiveIncidents.swift). */
export interface LiveCluster {
  id: string;
  name: string;
  critical: number;
  warning: number;
  /** When the oldest counted problem began (ms), absent when none is open. */
  since?: number;
  /** The agent's check (ms): the native side applies only a state newer than the one it shows. */
  checkedAt?: number;
  /** The worst problem's title. */
  first?: string;
}

/**
 * The clusters with push on, as the app sees them now: counted like the
 * headline and the push status (silenced issues and hints left out). A
 * cluster without an answer yet is left out, so an old activity is not ended
 * by a missing answer. A snapshot without `checkedAt` (before the agent's
 * first run) is not applied natively.
 */
export function liveClusters(
  clusters: ClusterConfig[],
  states: Record<string, ClusterState>,
): LiveCluster[] {
  return clusters
    .filter((c) => c.push && !c.demo && states[c.id]?.snapshot)
    .map((c) => {
      const counted = states[c.id]!.snapshot!.issues.filter(
        (i) => !i.silencedUntil && i.severity !== 'info',
      );
      const outages = counted.filter((i) => i.severity === 'critical');
      const warnings = counted.filter((i) => i.severity !== 'critical');
      const starts = counted.map((i) => Date.parse(i.since)).filter(Number.isFinite);
      const first = [...outages, ...warnings][0]?.title;
      const checked = Date.parse(states[c.id]!.snapshot!.checkedAt ?? '');
      return {
        id: c.id,
        name: c.name,
        critical: outages.length,
        warning: warnings.length,
        ...(starts.length ? { since: Math.min(...starts) } : {}),
        ...(Number.isFinite(checked) ? { checkedAt: checked } : {}),
        ...(first ? { first } : {}),
      };
    });
}

/**
 * iOS lets only the app in the foreground start a Live Activity, so the app
 * reports what it shows; the native side starts, updates or ends the
 * activity by the person's setting (docs/NOTIFICATIONS.md, "Live
 * notification"). Android draws its live notification from the pushes alone
 * and has no `syncLive`: the call fails quietly there, as on the web.
 */
@Injectable({ providedIn: 'root' })
export class LiveSync {
  private readonly native = inject(PushNative);
  private readonly clusters = inject(ClusterStore);
  private readonly status = inject(StatusStore);
  private sent = '';

  /** Sends the current state again, after the setting changed (the native side applies the new one). */
  resend(): void {
    const next = liveClusters(this.clusters.clusters(), this.status.states());
    this.sent = JSON.stringify(next);
    void this.native.syncLive(next);
  }

  constructor() {
    effect(() => {
      const next = liveClusters(this.clusters.clusters(), this.status.states());
      const json = JSON.stringify(next);
      if (json !== this.sent) {
        // Remembered when empty too: push turned on again sends the same state anew.
        this.sent = json;
        if (next.length > 0) {
          void this.native.syncLive(next);
        }
      }
    });
  }
}
