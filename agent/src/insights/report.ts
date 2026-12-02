import type { RecentAction } from '../actions/actions.service';
import type { IssueChange, IssueFact } from '../checks/types';
import type { Text } from '../i18n/text';
import type { Episode } from '../notify/digest';
import type { IssueView } from '../status/snapshot';

/**
 * What the app needs to write an incident report: the episode, what is known
 * about it now (cause, facts, the change before it, while the issue is still
 * open or was last seen), and the actions run on it during the episode. The
 * app writes the text in its own language and shares it.
 */
export interface IncidentReport {
  issueId: string;
  title: Text;
  severity: 'warning' | 'critical';
  module: string;
  start: string;
  end: string | null;
  durationMs: number;
  flaps?: number;
  silenced: boolean;
  cause?: Text;
  facts?: IssueFact[];
  change?: IssueChange;
  actions: { at: string; type: string; by: string; done: Text }[];
}

export function incidentReport(
  episodes: readonly Episode[],
  issueId: string,
  start: number,
  open: IssueView | undefined,
  actions: readonly RecentAction[],
  now: number,
): IncidentReport | null {
  const e = episodes.find((x) => x.id === issueId && x.start === start);
  if (!e) {
    return null;
  }
  const until = e.end ?? now;
  return {
    issueId,
    title: e.title,
    severity: e.severity,
    module: e.module,
    start: new Date(e.start).toISOString(),
    end: e.end === null ? null : new Date(e.end).toISOString(),
    durationMs: Math.max(0, until - e.start),
    ...(e.flaps ? { flaps: e.flaps } : {}),
    silenced: e.silenced,
    ...(open ? { cause: open.cause } : {}),
    ...(open?.facts ? { facts: open.facts } : {}),
    ...(open?.change ? { change: open.change } : {}),
    // A fix runs during the incident; one started up to 5 minutes before it opened counts (the issue waits 5 minutes).
    actions: actions
      .filter(
        (a) => a.issueId === issueId && Date.parse(a.at) >= e.start - 5 * 60_000 && Date.parse(a.at) <= until + 60_000,
      )
      .map(({ at, type, by, done }) => ({ at, type, by, done })),
  };
}
