import { t } from '../../i18n/text';
import { CoreCheck } from '../module';
import { ModuleContext, ModuleResult, Stat } from '../types';
import { evaluateOsSupport } from './evaluate';

/**
 * Whether the operating system of every node still gets security updates,
 * from the nodes the run reads anyway and the built-in table. Nothing leaves
 * the cluster.
 */
export class OsSupportCheck extends CoreCheck {
  readonly id = 'os-support';
  override readonly uses = ['nodes'] as const;
  readonly name = t('module.osSupport.name');
  readonly icon = 'server-outline';
  readonly description = t('module.osSupport.description');
  readonly reads = [];

  protected async check(ctx: ModuleContext): Promise<ModuleResult> {
    const nodes = ctx.inv.nodes.map((n) => ({ name: n.metadata.name, osImage: n.status?.nodeInfo?.osImage }));
    const { issues, firstEol, unknown } = evaluateOsSupport(nodes, ctx.now);
    const images = [...new Set(nodes.map((n) => n.osImage).filter((os): os is string => !!os))];
    const stats: Stat[] = [
      {
        label: t('osSupport.stat.os'),
        value: images.length > 1 ? t('osSupport.stat.mixed', { n: images.length }) : (images[0] ?? '?'),
      },
    ];
    if (firstEol) {
      stats.push({
        label: t('osSupport.stat.eol'),
        value: t('osSupport.date', { date: firstEol }),
        tone: issues.length === 0 ? 'ok' : issues.some((i) => i.severity === 'warning') ? 'warning' : 'muted',
      });
    }
    if (unknown > 0) {
      stats.push({ label: t('osSupport.stat.unknown'), value: `${unknown}/${nodes.length}`, tone: 'muted' });
    }
    return {
      issues,
      stats,
      summary:
        issues[0]?.title ?? (firstEol ? t('osSupport.summary.ok', { date: firstEol }) : t('osSupport.summary.unknown')),
    };
  }
}
