import { t } from '../../i18n/text';
import { CoreCheck } from '../module';
import { ModuleContext, ModuleResult, Stat } from '../types';
import { evaluateOsSupport } from './evaluate';

/** Whether the operating system of every node still gets security updates. Reads nothing beyond the inventory's nodes. */
export class OsSupportCheck extends CoreCheck {
  readonly id = 'os-support';
  override readonly uses = ['nodes'] as const;
  readonly name = t('module.os-support.name');
  // Already registered in the app, so no app change is needed.
  readonly icon = 'calendar-outline';
  readonly description = t('module.os-support.description');
  readonly reads = [];

  protected check(ctx: ModuleContext): Promise<ModuleResult> {
    const { systems, unknown, issues } = evaluateOsSupport(
      ctx.inv.nodes.map((n) => ({ node: n.metadata.name, osImage: n.status?.nodeInfo?.osImage })),
      ctx.now,
    );
    const first = systems[0];
    const stats: Stat[] = systems.map((s) => ({
      label: t('osSupport.stat.eol', { os: s.label }),
      value: t('osSupport.date', { date: s.eol }),
      tone: s.severity === 'warning' ? 'warning' : s.severity ? 'muted' : 'ok',
    }));
    if (unknown.length > 0) {
      stats.push({ label: t('osSupport.stat.unknown'), value: String(unknown.length), tone: 'muted' });
    }
    return Promise.resolve({
      issues,
      stats,
      summary:
        issues[0]?.title ?? (first ? t('osSupport.summary.ok', { date: first.eol }) : t('osSupport.summary.unknown')),
    });
  }
}
