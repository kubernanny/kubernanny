import { ageText, Issue, IssueSeverity } from '../../checks/types';
import { UPSTREAM } from '../../data/upstream.generated';
import { t, Text } from '../../i18n/text';

const DAY = 86_400_000;
/** A hint from this many days before the end. */
export const OS_HINT_DAYS = 90;
const NAMES_SHOWN = 6;

export type OsTable = Readonly<Record<string, Readonly<Record<string, { eol: string; extended?: string }>>>>;

export interface OsRelease {
  /** Product name at endoflife.date, the key of the table. */
  product: string;
  /** The release as the table names it: "24.04", "12", "9". */
  release: string;
  /** For people: "Ubuntu 24.04". */
  name: string;
}

/**
 * `osImage` is PRETTY_NAME of /etc/os-release. Only the distributions whose
 * releases end on a date are read; image-based ones that move on by
 * themselves (Talos, Flatcar, Fedora CoreOS, Bottlerocket) and anything
 * unknown are not judged. Point releases of the RHEL family end with the next
 * one, so only the major version counts. Raspbian is not Debian here: Debian's
 * long-term support does not build for it.
 */
const PATTERNS: readonly [RegExp, string, string][] = [
  [/^Ubuntu (\d+\.\d+)/, 'ubuntu', 'Ubuntu'],
  [/^Debian GNU\/Linux (\d+)/, 'debian', 'Debian'],
  [/^Rocky Linux (\d+)/, 'rocky-linux', 'Rocky Linux'],
  [/^AlmaLinux (\d+)/, 'almalinux', 'AlmaLinux'],
  [/^CentOS Linux (\d+)/, 'centos', 'CentOS Linux'],
  [/^CentOS Stream (\d+)/, 'centos-stream', 'CentOS Stream'],
  [/^Fedora Linux (\d+) \((?!CoreOS)/, 'fedora', 'Fedora'],
  [/^openSUSE Leap (\d+\.\d+)/, 'opensuse', 'openSUSE Leap'],
];

export function osRelease(osImage: string | undefined): OsRelease | null {
  for (const [pattern, product, label] of PATTERNS) {
    const release = pattern.exec(osImage ?? '')?.[1];
    if (release) {
      return { product, release, name: `${label} ${release}` };
    }
  }
  return null;
}

export interface OsState {
  issues: Issue[];
  /** The earliest end of support among the recognised releases (YYYY-MM-DD). */
  firstEol: string | null;
  /** Nodes whose release the table does not know. */
  unknown: number;
}

const end = (date: string) => Date.parse(`${date}T23:59:59Z`);

/**
 * One issue per release, naming its nodes: a warning past the end of support,
 * a hint shortly before. While paid or opt-in extended support still runs it
 * stays a hint: whether a node uses it does not show in the Kubernetes API,
 * and a warning nobody can clear would be a false alarm.
 */
export function evaluateOsSupport(
  nodes: { name: string; osImage?: string }[],
  now: Date,
  table: OsTable = UPSTREAM.osEol,
): OsState {
  const releases = new Map<string, OsRelease & { eol: string; extended?: string; nodes: string[] }>();
  let unknown = 0;
  for (const node of nodes) {
    const os = osRelease(node.osImage);
    const support = os ? table[os.product]?.[os.release] : undefined;
    if (!os || !support) {
      unknown++;
      continue;
    }
    const seen = releases.get(os.name) ?? { ...os, ...support, nodes: [] };
    seen.nodes.push(node.name);
    releases.set(os.name, seen);
  }

  const sorted = [...releases.values()].sort((a, b) => a.eol.localeCompare(b.eol) || a.name.localeCompare(b.name));
  const issues: Issue[] = [];
  for (const os of sorted) {
    const left = end(os.eol) - now.getTime();
    if (left > OS_HINT_DAYS * DAY) {
      continue;
    }
    const ended = left < 0;
    const extended = os.extended !== undefined && end(os.extended) > now.getTime() ? os.extended : undefined;
    const severity: IssueSeverity = ended && !extended ? 'warning' : 'info';
    const names = [...os.nodes].sort();
    const parts: Text[] = [
      ended ? t('osSupport.cause.ended', { date: os.eol }) : t('osSupport.cause.ending', { date: os.eol }),
      ...(extended ? [t('osSupport.cause.extended', { date: extended })] : []),
      t('osSupport.cause.nodes', {
        nodes: names.slice(0, NAMES_SHOWN).join(', ') + (names.length > NAMES_SHOWN ? ', …' : ''),
      }),
      t('osSupport.cause.upgrade'),
    ];
    issues.push({
      id: `os-support/${os.product}-${os.release}`,
      check: 'os-support',
      severity,
      title: ended
        ? t('osSupport.ended.title', { os: os.name })
        : t('osSupport.ending.title', { os: os.name, age: ageText(left) }),
      cause: t('common.sentences', { parts }),
      actions: [],
    });
  }
  return { issues, firstEol: sorted[0]?.eol ?? null, unknown };
}
