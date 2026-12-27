import { ageText, Issue, IssueSeverity } from '../../checks/types';
import { t, Text } from '../../i18n/text';
import { OS_EOL, osLabel, OsTable, OsVersion, osVersion } from './systems';

const DAY = 86_400_000;
/** Warning this close to the end of updates, a hint from HINT_DAYS on: the same as for Kubernetes itself. */
const WARN_DAYS = 60;
const HINT_DAYS = 120;
/** Node names a cause spells out; the rest is a number. */
const MAX_NODES = 5;

export interface NodeOs {
  node: string;
  osImage?: string;
}

export interface OsState {
  /** One entry per operating system version the table knows, soonest end first. */
  systems: { label: string; eol: string; severity: IssueSeverity | null }[];
  /** Nodes whose system is not in the table: nothing is said about them. */
  unknown: string[];
  issues: Issue[];
}

const endOf = (date: string) => Date.parse(`${date}T23:59:59Z`);

/** The release of the same distribution that is maintained longest, so an LTS rather than the newest interim one. */
function longestMaintained({ distribution, release }: OsVersion, table: OsTable, now: Date): string | null {
  const [best] = Object.entries(table[distribution] ?? {})
    .filter(([name, r]) => name !== release && endOf(r.eol) - now.getTime() > HINT_DAYS * DAY)
    .sort(([, a], [, b]) => b.eol.localeCompare(a.eol));
  return best ? osLabel({ distribution, release: best[0] }) : null;
}

/** Compares every node's operating system with the end-of-support table; one issue per version, not per node. */
export function evaluateOsSupport(nodes: NodeOs[], now: Date, table: OsTable = OS_EOL): OsState {
  const unknown: string[] = [];
  const groups = new Map<string, { os: OsVersion; nodes: string[] }>();
  for (const { node, osImage } of nodes) {
    const os = osVersion(osImage);
    if (!os || !table[os.distribution]?.[os.release]) {
      unknown.push(node);
      continue;
    }
    const key = `${os.distribution}-${os.release}`;
    const group = groups.get(key) ?? groups.set(key, { os, nodes: [] }).get(key)!;
    group.nodes.push(node);
  }

  const systems: OsState['systems'] = [];
  const issues: Issue[] = [];
  const bySoonest = [...groups]
    .map(([key, group]) => ({ key, ...group, dates: table[group.os.distribution]![group.os.release]! }))
    .sort((a, b) => a.dates.eol.localeCompare(b.dates.eol));
  for (const { key, os, nodes: names, dates } of bySoonest) {
    const label = osLabel(os);
    const left = endOf(dates.eol) - now.getTime();
    const ended = left < 0;
    const severity: IssueSeverity | null =
      left <= WARN_DAYS * DAY ? 'warning' : left <= HINT_DAYS * DAY ? 'info' : null;
    systems.push({ label, eol: dates.eol, severity });
    if (!severity) {
      continue;
    }
    const next = longestMaintained(os, table, now);
    const parts: Text[] = [
      t(ended ? 'osSupport.cause.ended' : 'osSupport.cause.ending', { date: dates.eol }),
      t('osSupport.cause.nodes', {
        nodes: names.slice(0, MAX_NODES).join(', '),
        more: Math.max(0, names.length - MAX_NODES),
      }),
      next ? t('osSupport.cause.next', { next }) : t('osSupport.cause.newer'),
    ];
    if (dates.extended && endOf(dates.extended) > now.getTime()) {
      parts.push(t('osSupport.cause.extended', { date: dates.extended }));
    }
    issues.push({
      id: `os-support/${key}`,
      check: 'os-support',
      severity,
      title: ended
        ? t('osSupport.ended.title', { os: label })
        : t('osSupport.ending.title', { os: label, age: ageText(left) }),
      cause: t('common.sentences', { parts }),
      actions: [],
    });
  }
  return { systems, unknown, issues };
}
