import type { Certificate } from '../../checks/certificates.check';
import {
  evaluateRoutes,
  evaluateServedCertificates,
  routeTargets,
  Served,
  TlsHost,
  tlsHosts,
} from '../../checks/routes.check';
import { t } from '../../i18n/text';
import { servedCertificate } from '../../util/served-certificate';
import { CoreCheck } from '../module';
import { ModuleContext, ModuleResult, Stat } from '../types';

/** Hosts asked per run, a few at a time; a certificate that is fine is asked for again after a while. */
const MAX_HOSTS = 100;
const PARALLEL = 5;
const RECHECK_MS = 30 * 60_000;

export class RoutesCheck extends CoreCheck {
  readonly id = 'routes';
  override readonly uses = [
    'pods',
    'deployments',
    'statefulsets',
    'daemonsets',
    'services',
    'ingresses',
    'httpRoutes',
    'ingressRoutes',
  ] as const;
  readonly name = t('module.routes.name');
  readonly icon = 'link-outline';
  readonly description = t('module.routes.description');
  readonly reads = [
    {
      group: 'cert-manager.io',
      resource: 'certificates',
      why: 'whether an expiring certificate is one cert-manager already reports',
    },
  ];
  private readonly cache = new Map<string, { at: number; cert: Served }>();

  constructor(private readonly ask: typeof servedCertificate = servedCertificate) {
    super();
  }

  protected async check(ctx: ModuleContext): Promise<ModuleResult> {
    const hosts = tlsHosts(ctx.inv).slice(0, MAX_HOSTS);
    // Outside the cluster (development, demo) a ClusterIP leads nowhere.
    const served = ctx.kube.inCluster ? await this.served(hosts, ctx.now.getTime()) : [];
    const opts = { warnDays: ctx.config.certWarnDays, criticalDays: ctx.config.certCriticalDays };
    let certificates = evaluateServedCertificates(served, ctx.now, opts);
    if (certificates.length > 0 && ctx.inv.groups.has('cert-manager.io')) {
      const known = await this.reportedByCertManager(ctx, served);
      certificates = certificates.filter((i) => !known.has(i.id));
    }
    const targets = routeTargets(ctx.inv).length;
    const issues = [...evaluateRoutes(ctx.inv), ...certificates];
    const stats: Stat[] = [{ label: t('routes.stat.routes'), value: String(targets) }];
    if (hosts.length > 0) {
      stats.push({ label: t('routes.stat.certificates'), value: `${served.length}/${hosts.length}` });
    }
    return {
      issues,
      stats,
      summary: issues.length
        ? t('routes.summary.problems', { n: issues.length })
        : t('routes.summary.ok', { n: targets }),
    };
  }

  /**
   * Issues about the very certificate a cert-manager Certificate describes:
   * its module reports that one, with the reason and a way to renew it. A
   * renewed Certificate whose old copy is still served stays here.
   */
  private async reportedByCertManager(
    ctx: ModuleContext,
    served: { host: TlsHost; cert: Served }[],
  ): Promise<Set<string>> {
    const certs = await ctx.kube
      .list<Certificate>('/apis/cert-manager.io/v1/certificates')
      .then((l) => l ?? [])
      .catch(() => []);
    return new Set(
      served
        .filter(({ host, cert }) =>
          certs.some(
            (c) =>
              c.metadata.namespace === host.namespace &&
              c.spec?.secretName === host.secret &&
              Math.abs(Date.parse(c.status?.notAfter ?? '') - cert.notAfter) < 60_000,
          ),
        )
        .map(({ host }) => `routes/certificate/${host.host}`),
    );
  }

  private async served(hosts: TlsHost[], now: number): Promise<{ host: TlsHost; cert: Served }[]> {
    const keyOf = (h: TlsHost) => `${h.address} ${h.host}`;
    const wanted = new Set(hosts.map(keyOf));
    for (const key of this.cache.keys()) {
      if (!wanted.has(key)) {
        this.cache.delete(key);
      }
    }
    const queue = hosts.filter((h) => {
      const known = this.cache.get(keyOf(h));
      // One in its last weeks is asked every run, so the issue ends with the renewal.
      return !known || now - known.at > RECHECK_MS || known.cert.notAfter - now < 30 * 86_400_000;
    });
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let h = queue.shift(); h; h = queue.shift()) {
          const cert = await this.ask(h.address, h.host.replace(/^\*\./, 'www.'));
          if (cert) {
            this.cache.set(keyOf(h), { at: now, cert });
          } else {
            this.cache.delete(keyOf(h));
          }
        }
      }),
    );
    return hosts.flatMap((host) => {
      const known = this.cache.get(keyOf(host));
      return known ? [{ host, cert: known.cert }] : [];
    });
  }
}
