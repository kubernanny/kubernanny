import { KubeClient } from './kube-client';

/** What the kubelet sends at most per read; it stops there, and the lines it leaves out are the newest. */
export const LOG_READ_BYTES = 4 * 1024 * 1024;

/**
 * The newest `keep` bytes of a pod's log, in whole lines. `limitBytes` alone
 * would do the opposite: the kubelet starts at the oldest line asked for and
 * stops at the limit, so a pod that logs a lot would show everything but the
 * lines around its crash. A read that ran into the limit is repeated with a
 * tenth of the lines.
 */
export async function podLogTail(
  kube: KubeClient,
  path: string,
  params: Record<string, string>,
  { lines, keep }: { lines: number; keep: number },
): Promise<string> {
  for (let tail = lines; ; tail = Math.ceil(tail / 10)) {
    const query = new URLSearchParams({
      ...params,
      timestamps: 'true',
      tailLines: String(tail),
      limitBytes: String(LOG_READ_BYTES),
    });
    const text = await kube.text(`${path}?${query}`, 2 * LOG_READ_BYTES);
    const bytes = Buffer.from(text);
    if (bytes.length >= LOG_READ_BYTES && tail > 1) {
      continue;
    }
    if (bytes.length <= keep) {
      return text;
    }
    const newest = bytes.subarray(bytes.length - keep);
    const firstBreak = newest.indexOf(0x0a);
    return newest.subarray(firstBreak >= 0 && firstBreak < newest.length - 1 ? firstBreak + 1 : 0).toString();
  }
}
