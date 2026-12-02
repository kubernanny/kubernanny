import { t } from '../../i18n/text';
import { routeDetails } from '../details';
import { Integration } from '../module';
import { ModuleContext, ModuleResult } from '../types';
import {
  evaluateErrorRates,
  failingRoutes,
  noPrometheus,
  routeEvidence,
  routeTraffic,
  trafficStats,
} from './ingress-errors';

/**
 * Server errors per Traefik router, from Traefik's own Prometheus metrics.
 * Router metrics need `metrics.prometheus.addRoutersLabels` (off by
 * default); without them the service metrics (on by default) are used.
 * Traefik's own routers (`…@internal`: dashboard, ping, metrics) are left out.
 */
export class TraefikIntegration extends Integration {
  readonly id = 'traefik';
  readonly reads = [];
  // Prometheus is plain HTTP inside the cluster: no actions, and none are offered anyway.
  override readonly untrusted = true;

  protected async inspect(ctx: ModuleContext): Promise<ModuleResult> {
    if (!ctx.prom) {
      return { ...noPrometheus(), summary: t('ingress.summary.noPrometheus') };
    }
    const internal = 'router!~".*@internal"';
    let source = { metric: 'traefik_router_requests_total', by: 'router', filter: internal };
    let routes = await routeTraffic(ctx.prom, source.metric, [source.by], 'code', source.filter);
    if (routes.length === 0) {
      source = { metric: 'traefik_service_requests_total', by: 'service', filter: 'service!~".*@internal"' };
      routes = await routeTraffic(ctx.prom, source.metric, [source.by], 'code', source.filter);
    }
    let issues = evaluateErrorRates(this.id, routes);
    if (issues.length > 0) {
      // Only now the evidence: three more queries, for failing routes only.
      const evidence = await routeEvidence(
        ctx.prom,
        source.metric,
        [source.by],
        'code',
        source.filter,
        source.metric.replace('_requests_total', '_request_duration_seconds_bucket'),
      );
      issues = evaluateErrorRates(this.id, routes, { ...evidence, inv: ctx.inv, now: ctx.now });
    }
    return {
      issues,
      stats: trafficStats(routes, issues),
      details: routeDetails(routes, failingRoutes(this.id, issues)),
      summary: issues[0]?.title ?? t('ingress.summary.ok', { n: routes.length }),
    };
  }
}
