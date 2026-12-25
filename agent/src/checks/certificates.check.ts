import { raw, t } from '../i18n/text';
import { ageText, Condition, condition, Issue, IssueAction, ObjectMeta } from './types';

export interface Certificate {
  metadata: ObjectMeta;
  spec?: { secretName?: string; dnsNames?: string[] };
  status?: { conditions?: Condition[]; notAfter?: string; renewalTime?: string };
}

export interface CertificateOptions {
  /** cert-manager renews a 90-day certificate 30 days before expiry, so under 14 days its renewal is failing. */
  warnDays: number;
  criticalDays: number;
}

/** How long past its planned time a renewal may take before it counts as failing. */
const RENEWAL_GRACE_MS = 3_600_000;

/**
 * Whether cert-manager should have renewed it by now. Days left alone do not
 * say that: a certificate that lives six days is always close to its end, and
 * healthy as long as its renewal is still ahead.
 */
export function renewalOverdue(cert: Certificate, now: Date): boolean {
  const renewal = Date.parse(cert.status?.renewalTime ?? '');
  return !Number.isFinite(renewal) || now.getTime() - renewal > RENEWAL_GRACE_MS;
}

export function evaluateCertificates(certs: Certificate[], now: Date, opts: CertificateOptions): Issue[] {
  const issues: Issue[] = [];
  for (const cert of certs) {
    const ns = cert.metadata.namespace ?? 'default';
    const name = cert.metadata.name;
    const id = `certificates/${ns}/${name}`;
    const host = cert.spec?.dnsNames?.[0] ?? name;
    const notAfter = Date.parse(cert.status?.notAfter ?? '');
    const left = notAfter - now.getTime();
    // Renew (what `cmctl renew` does), unless cert-manager is issuing right now anyway.
    const renew: IssueAction[] =
      condition(cert.status?.conditions, 'Issuing')?.status === 'True'
        ? []
        : [{ type: 'reconcile-now', kind: 'Certificate', namespace: ns, name }];

    if (Number.isFinite(notAfter) && left <= 0) {
      issues.push({
        id,
        check: 'certificates',
        severity: 'critical',
        title: t('certificates.expired.title', { host }),
        cause: t('certificates.expired.cause', {
          age: ageText(-left),
          message: condition(cert.status?.conditions, 'Ready')?.message,
        }),
        actions: renew,
      });
      continue;
    }

    const ready = condition(cert.status?.conditions, 'Ready');
    if (ready && ready.status !== 'True') {
      const issuing = condition(cert.status?.conditions, 'Issuing');
      // cert-manager often says the same in both.
      const message = [...new Set([ready.message, issuing?.status === 'True' ? issuing.message : undefined])]
        .filter(Boolean)
        .join(' ');
      issues.push({
        id,
        check: 'certificates',
        severity: Number.isFinite(left) && left < opts.criticalDays * 86_400_000 ? 'critical' : 'warning',
        title: t('certificates.notReady.title', { host }),
        cause: message ? raw(message) : t('certificates.notReady.cause'),
        actions: renew,
      });
      continue;
    }

    if (Number.isFinite(notAfter) && left < opts.warnDays * 86_400_000 && renewalOverdue(cert, now)) {
      issues.push({
        id,
        check: 'certificates',
        severity: left < opts.criticalDays * 86_400_000 ? 'critical' : 'warning',
        title: t('certificates.expiring.title', { host, age: ageText(left) }),
        cause: t('certificates.expiring.cause', { planned: cert.status?.renewalTime?.slice(0, 10) }),
        actions: renew,
      });
    }
  }
  return issues;
}
