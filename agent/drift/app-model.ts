/**
 * The app keeps a hand-written copy of the agent's response types
 * (app/src/app/core/agent.model.ts). This file only compiles while every
 * agent type, as it goes over the wire (each Text rendered to a string), can
 * be read as the app's copy: a renamed, retyped or dropped field fails
 * `npm run typecheck` and the drift spec. Extra fields on the agent's side
 * are fine (the app may ignore them).
 *
 * `released-agent.model.ts` is the copy of the oldest app that has to work
 * with this agent (docs/STABILITY.md): changing the agent and today's app
 * together is not enough, phones may still have that one. Never edit it to
 * get this green; it is replaced on a major release only.
 */
import type * as App from '../../app/src/app/core/agent.model';
import type { RollbackApp } from '../src/checks/argocd-rollback';
import type { DashboardFeatures, DashboardItem, DashboardView, PanelData } from '../src/dashboards/dashboards.service';
import type { Text } from '../src/i18n/text';
import type { ModuleView } from '../src/modules/types';
import type { SettingsPatch, SettingsView } from '../src/settings/settings.service';
import type { IssueView, Overview, Snapshot } from '../src/status/snapshot';
import type { BackupRow, BackupsView, BackupTargetView } from '../src/views/backups';
import type { EventView } from '../src/views/events';
import type { HistoryView, Series } from '../src/views/history';
import type { IncidentsView, IncidentView } from '../src/views/incidents';
import type { NetworkView } from '../src/views/network';
import type { NodeView } from '../src/views/nodes';
import type { StorageView } from '../src/views/storage';
import type { ContainerView, WorkloadView } from '../src/views/workloads';
import type * as Released from './released-agent.model';

/** What JSON.stringify makes of a value after `localize`: every Text becomes a string. */
type Wire<T> = T extends Text
  ? string
  : T extends string | number | boolean | null | undefined
    ? T
    : T extends readonly unknown[]
      ? { -readonly [K in keyof T]: Wire<T[K]> }
      : T extends object
        ? { -readonly [K in keyof T]: Wire<T[K]> }
        : T;

/**
 * `A` without the values and `type`s (actions, targets) `B` does not know. An
 * older app leaves those out, so only a field it reads can break it.
 */
type AsSeen<A, B> = A extends string
  ? string extends A
    ? A
    : A extends B
      ? A
      : never
  : A extends number | boolean | null | undefined
    ? A
    : A extends readonly unknown[]
      ? number extends A['length']
        ? AsSeen<A[number], B extends readonly (infer E)[] ? E : never>[]
        : A
      : A extends { type: infer T extends string }
        ? string extends T
          ? A
          : B extends { type: infer U }
            ? T extends U
              ? Fields<A, B>
              : never
            : never
        : Fields<A, NonNullable<B>>;
type Fields<A, B> = { [K in keyof A]: K extends keyof B ? AsSeen<A[K], B[K]> : A[K] };

/** Fails to compile unless `A` (the agent's wire form) is assignable to `B` (an app's copy). */
type Reads<A, B> = [A] extends [B] ? true : { drift: [A, 'is not assignable to', B] };
/** Today's app and the released one. */
type BothRead<A, Now, Old> =
  Reads<A, Now> extends true
    ? Reads<AsSeen<A, Old>, Old> extends true
      ? true
      : { releasedAppBreaks: Reads<AsSeen<A, Old>, Old> }
    : Reads<A, Now>;
const ok = <T extends true>(): T => true as T;

export const checks = [
  ok<BothRead<Wire<Snapshot>, App.Snapshot, Released.Snapshot>>(),
  ok<BothRead<Wire<IssueView>, App.Issue, Released.Issue>>(),
  ok<BothRead<Wire<Overview>, App.Overview, Released.Overview>>(),
  ok<BothRead<Wire<ModuleView>, App.ModuleView, Released.ModuleView>>(),
  ok<BothRead<Wire<NodeView>, App.NodeView, Released.NodeView>>(),
  ok<BothRead<Wire<WorkloadView>, App.WorkloadView, Released.WorkloadView>>(),
  ok<BothRead<Wire<ContainerView>, App.ContainerView, Released.ContainerView>>(),
  ok<BothRead<Wire<StorageView>, App.StorageView, Released.StorageView>>(),
  ok<BothRead<Wire<NetworkView>, App.NetworkView, Released.NetworkView>>(),
  ok<BothRead<Wire<EventView>, App.EventView, Released.EventView>>(),
  ok<BothRead<Wire<IncidentView>, App.IncidentView, Released.IncidentView>>(),
  ok<BothRead<Wire<IncidentsView>, App.IncidentsView, Released.IncidentsView>>(),
  ok<BothRead<Wire<BackupRow>, App.BackupRow, Released.BackupRow>>(),
  ok<BothRead<Wire<BackupTargetView>, App.BackupTargetView, Released.BackupTargetView>>(),
  ok<BothRead<Wire<BackupsView>, App.BackupsView, Released.BackupsView>>(),
  ok<BothRead<Wire<HistoryView>, App.HistoryView, Released.HistoryView>>(),
  ok<BothRead<Wire<Series>, App.Series, Released.Series>>(),
  ok<BothRead<Wire<SettingsView>, App.SettingsView, Released.SettingsView>>(),
  ok<BothRead<Wire<RollbackApp>, App.RollbackApp, Released.RollbackApp>>(),
  ok<BothRead<Wire<DashboardFeatures>, App.DashboardFeatures, Released.DashboardFeatures>>(),
  ok<BothRead<Wire<DashboardItem>, App.DashboardItem, Released.DashboardItem>>(),
  ok<BothRead<Wire<DashboardView>, App.DashboardView, Released.DashboardView>>(),
  ok<BothRead<Wire<PanelData>, App.PanelData, Released.PanelData>>(),
  // The other direction for what the app sends.
  ok<Reads<App.SettingsPatch, SettingsPatch>>(),
  ok<Reads<Released.SettingsPatch, SettingsPatch>>(),
];
