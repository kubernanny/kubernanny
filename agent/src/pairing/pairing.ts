import { createHash, randomInt, timingSafeEqual } from 'node:crypto';

import QRCode from 'qrcode';

import { IdentityService } from '../auth/identity.service';
import type { Config } from '../config';
import { render, t, Text } from '../i18n/text';
import { Logger } from '../logger';
import { relayHttpUrl } from '../relay/relay-url';

/** No 0/O, 1/I/L: the code is also typed by hand. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 10;
export const CODE_TTL_MS = 60 * 60_000;
/**
 * Wrong attempts, direct or through the relay, are counted per window. Past
 * the limit a wrong attempt is answered `throttled` (429) instead of
 * `invalid`, and the agent logs once per window that someone is guessing.
 *
 * The code itself is never burnt by wrong attempts, and the right code is
 * compared before the throttle: a stranger who keeps sending wrong codes can
 * neither invalidate the code nor keep its owner from pairing. What bounds
 * guessing is the code's size (31^10, about 8 * 10^14) against the agent's
 * shared budget for unknown keys (E2eService: about 7200 attempts an hour at
 * most, so under 10^-11 per code), not this counter.
 */
export const MAX_FAILURES_PER_WINDOW = 5;
export const FAILURE_WINDOW_MS = 10 * 60_000;

export type RedeemResult = 'ok' | 'invalid' | 'throttled';

/** Draws the pairing link as a large QR code in the browser; the link stays in the fragment (docs/PROTOCOL.md#pairing). */
const QR_PAGE = 'https://kubernanny.app/qr';
/** Light modules around the code: the QR standard asks for four. */
const QUIET_ZONE = 4;

/**
 * The QR code as plain text, for the log: half blocks (two module rows per
 * line, 53 columns for a link with a relay, so it fits an 80-column
 * terminal), a quiet zone of four and no ANSI escapes (Loki and others show
 * those as text, which shifts every row).
 *
 * The blocks draw the LIGHT modules: terminals and log viewers (Argo CD's
 * included) are dark, so the dark modules are the background and the code
 * reads the right way round there; on a light background it is inverted,
 * which phone scanners read too.
 *
 * Log viewers that space their lines apart (Argo CD: 1.5rem lines at 14px)
 * tear any text QR code apart; no layout decoded reliably at that spacing in
 * our tests. The image link printed under it is the fix there.
 */
export function terminalQr(link: string): string {
  const { modules } = QRCode.create(link, { errorCorrectionLevel: 'L' });
  const size = modules.size;
  const light = (x: number, y: number) => !(x >= 0 && y >= 0 && x < size && y < size && modules.get(y, x) === 1);
  const lines: string[] = [];
  for (let y = -QUIET_ZONE; y < size + QUIET_ZONE; y += 2) {
    let line = '';
    for (let x = -QUIET_ZONE; x < size + QUIET_ZONE; x++) {
      const top = light(x, y);
      const bottom = y + 1 < size + QUIET_ZONE ? light(x, y + 1) : false;
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
    }
    lines.push(line.trimEnd());
  }
  return lines.join('\n');
}

const normalize = (typed: string) => typed.trim().toUpperCase().replace(/[\s-]/g, '');
const digest = (s: string) => createHash('sha256').update(s).digest();

export interface PairingLinks {
  /** Opens the native app (custom URL scheme), also from the phone's camera. */
  app: string;
  /** The web UI the agent serves itself; the code travels in the fragment, which never reaches a server log. */
  web: string | null;
  /** The app link drawn as a large QR code on kubernanny.app, for log viewers that tear the text one apart. */
  image: string;
  /** How to reach the agent when it has no public URL. */
  portForward: string;
}

/**
 * One-time pairing codes. A code lets one device register its public key,
 * once, for an hour (10 characters of 31 symbols, see MAX_FAILURES_PER_WINDOW
 * for what limits guessing). Pod logs are often shipped to Loki
 * and readable by many: a code there is worth little, it expires and works
 * only once, and the device that used it shows up in every device list.
 *
 * The links also carry the agent's public key (`key=`): the app pins it, so
 * it talks to this agent and nobody in between, whatever the network does.
 */
export class PairingService {
  private readonly logger = new Logger(PairingService.name);
  private current: { hash: Buffer; expires: number } | null = null;
  /** The code redeemed last, until its device is saved. */
  private used: { hash: Buffer; expires: number } | null = null;
  /** Times of recent wrong attempts, oldest first. */
  private failures: number[] = [];
  private warnedAt = -Infinity;

  constructor(
    private readonly config: Config,
    private readonly identity: IdentityService,
  ) {}

  /** A fresh code; any earlier one stops working. */
  issue(now = Date.now()): string {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += ALPHABET[randomInt(ALPHABET.length)];
    }
    this.current = { hash: digest(code), expires: now + CODE_TTL_MS };
    this.failures = [];
    return code;
  }

  /**
   * `ok` once for the right, unexpired code (which is then used up). A wrong
   * one is `invalid`, or `throttled` past MAX_FAILURES_PER_WINDOW wrong ones
   * in the window. The comparison comes first, so the throttle never stands
   * between the code's owner and the pairing.
   */
  redeem(candidate: string, now = Date.now()): RedeemResult {
    const code = normalize(candidate);
    if (this.current && now > this.current.expires) {
      this.current = null;
    }
    if (this.current && this.matches(code)) {
      this.used = this.current;
      this.current = null;
      this.failures = [];
      return 'ok';
    }
    // A blank code is an ordinary wrong attempt.
    this.failures = this.failures.filter((at) => now - at < FAILURE_WINDOW_MS);
    this.failures.push(now);
    if (this.failures.length <= MAX_FAILURES_PER_WINDOW) {
      return 'invalid';
    }
    if (now - this.warnedAt >= FAILURE_WINDOW_MS) {
      this.warnedAt = now;
      this.logger.warn(
        `more than ${MAX_FAILURES_PER_WINDOW} wrong pairing codes in ${FAILURE_WINDOW_MS / 60_000} minutes; someone may be guessing (the code stays valid)`,
      );
    }
    // Bounded: only the window's attempts are kept, and they cost one comparison each.
    this.failures = this.failures.slice(-MAX_FAILURES_PER_WINDOW - 1);
    return 'throttled';
  }

  /**
   * The device that redeemed the last code could not be saved: the code works
   * again, unless a newer one has been issued since. Only for the caller that
   * got `ok`; until then the code is used up, so two devices never share one.
   */
  restore(candidate: string): void {
    if (this.used && timingSafeEqual(digest(normalize(candidate)), this.used.hash)) {
      this.current ??= this.used;
      this.used = null;
    }
  }

  private matches(code: string): boolean {
    return code.length > 0 && timingSafeEqual(digest(code), this.current!.hash);
  }

  links(code: string): PairingLinks {
    const url = this.config.publicUrl ?? 'http://localhost:8080';
    const key = this.identity.publicKey;
    // The app falls back to the relay when the address is out of reach; it addresses the agent there by its key.
    const relay: Record<string, string> = this.config.relayUrl ? { relay: relayHttpUrl(this.config.relayUrl) } : {};
    const app = `kubernanny://pair?${new URLSearchParams({ url, code, name: this.config.clusterName, key, ...relay })}`;
    const web = this.config.webRoot
      ? `${url}/#/pair?${new URLSearchParams({ code, name: this.config.clusterName, key, ...relay })}`
      : null;
    return {
      app,
      web,
      image: `${QR_PAGE}#${encodeURIComponent(app)}`,
      portForward: `kubectl -n ${this.config.namespace} port-forward svc/kubernanny 8080:80`,
    };
  }

  /** The block the agent logs on start: `kubectl logs deploy/kubernanny` is the whole pairing step. */
  async banner(code: string): Promise<string> {
    const links = this.links(code);
    const qr = terminalQr(links.app);
    // Pod logs have no reader to ask, so the banner speaks the agent's LANGUAGE.
    const s = (text: Text) => render(text, this.config.language);
    const lines = [
      '',
      s(t('banner.ready', { cluster: this.config.clusterName })),
      '',
      s(t('banner.scan')),
      qr,
      s(t('banner.image', { link: links.image })),
      '',
      s(t('banner.link', { link: links.app })),
    ];
    if (links.web) {
      lines.push('', s(t('banner.web', { link: links.web })));
    }
    if (!this.config.publicUrl) {
      lines.push('', s(t('banner.noIngress', { command: links.portForward })), s(t('banner.thenLocalhost')));
    }
    lines.push(
      '',
      s(t('banner.code', { code: `${code.slice(0, 5)}-${code.slice(5)}` })),
      s(t('banner.key', { fingerprint: this.identity.fingerprint })),
      s(
        t('banner.expired', {
          command: `kubectl -n ${this.config.namespace} exec deploy/kubernanny -- node dist/cli.js pair`,
        }),
      ),
      '',
    );
    return lines.join('\n');
  }
}
