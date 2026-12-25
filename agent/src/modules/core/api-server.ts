import {
  CONTROL_PLANE_LEASES,
  ControlPlaneLease,
  evaluateControlPlane,
  evaluateStaleApis,
  evaluateTerminatingNamespaces,
} from '../../checks/control-plane.check';
import { evaluateApiServerCertificate } from '../../checks/maintenance.check';
import { ageText } from '../../checks/types';
import { t } from '../../i18n/text';
import { CoreCheck } from '../module';
import { ModuleContext, ModuleResult, Stat } from '../types';

export class ApiServerCheck extends CoreCheck {
  readonly id = 'apiserver';
  override readonly uses = [] as const;
  readonly name = t('module.apiserver.name');
  readonly icon = 'globe-outline';
  readonly description = t('module.apiserver.description');
  readonly reads = [];
  private readonly seenFresh = new Set<ControlPlaneLease>();
  private readonly staleSince = new Map<string, number>();

  protected async check(ctx: ModuleContext): Promise<ModuleResult> {
    const notAfter = await ctx.kube.apiServerCertificate();
    const certificate = evaluateApiServerCertificate(notAfter, ctx.now);
    const [renewed, stale] = await Promise.all([this.leases(ctx), ctx.kube.staleApis().catch(() => null)]);
    const controlPlane = evaluateControlPlane(ctx.inv, renewed, this.seenFresh);
    const issues = [
      ...certificate,
      ...controlPlane,
      ...evaluateStaleApis(stale ?? [], this.staleSince, ctx.now),
      ...evaluateTerminatingNamespaces(ctx.inv),
    ];
    const stats: Stat[] = [{ label: t('stat.version'), value: ctx.inv.version?.gitVersion ?? '?' }];
    if (notAfter) {
      stats.push({
        label: t('apiserver.stat.certValidUntil'),
        value: notAfter.toISOString().slice(0, 10),
        tone: certificate.length ? 'warning' : 'ok',
      });
    }
    if (renewed.size > 0) {
      stats.push({
        label: t('apiserver.stat.controlPlane'),
        value: `${renewed.size - controlPlane.length}/${renewed.size}`,
        tone: controlPlane.length ? 'critical' : 'ok',
      });
    }
    return {
      issues,
      stats,
      summary: issues.length
        ? issues[0].title
        : notAfter
          ? t('apiserver.summary.cert', { age: ageText(notAfter.getTime() - ctx.now.getTime()) })
          : t('apiserver.summary.reachable'),
    };
  }

  /**
   * When the scheduler and the controller manager last renewed their leases.
   * One that is missing (no leader election, a managed control plane) or may
   * not be read (an installation without the Role in kube-system) is left out:
   * no verdict, never an issue.
   */
  private async leases(ctx: ModuleContext): Promise<Map<ControlPlaneLease, number>> {
    const out = new Map<ControlPlaneLease, number>();
    await Promise.all(
      CONTROL_PLANE_LEASES.map(async (name) => {
        const lease = await ctx.kube
          .get<{ spec?: { renewTime?: string } }>(`/apis/coordination.k8s.io/v1/namespaces/kube-system/leases/${name}`)
          .catch(() => null);
        const at = Date.parse(lease?.spec?.renewTime ?? '');
        if (Number.isFinite(at)) {
          out.set(name, at);
          if (ctx.now.getTime() - at < 60_000) {
            this.seenFresh.add(name);
          }
        }
      }),
    );
    return out;
  }
}
