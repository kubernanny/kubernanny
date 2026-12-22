import { describe, expect, it } from 'vitest';

import { KubeClient } from './kube-client';
import { LOG_READ_BYTES, podLogTail } from './pod-log';

/** A kubelet: the last `tailLines` lines, from the oldest on, cut off at `limitBytes`. */
class Kubelet extends KubeClient {
  readonly tails: number[] = [];
  constructor(private readonly log: string[]) {
    super();
  }
  override async text(path: string): Promise<string> {
    const params = new URL(path, 'http://k').searchParams;
    const tail = Number(params.get('tailLines'));
    this.tails.push(tail);
    return this.log
      .slice(-tail)
      .map((l) => `${l}\n`)
      .join('')
      .slice(0, Number(params.get('limitBytes')));
  }
}

const read = (kube: KubeClient, keep = 1024) => podLogTail(kube, '/log', { container: 'c' }, { lines: 300, keep });

describe('podLogTail', () => {
  it('returns a short log as it is', async () => {
    const kube = new Kubelet(['a', 'b']);
    expect(await read(kube)).toBe('a\nb\n');
    expect(kube.tails).toEqual([300]);
  });

  it('keeps the newest whole lines', async () => {
    const text = await read(new Kubelet(Array.from({ length: 300 }, (_, i) => `line ${i} ${'ü'.repeat(20)}`)));
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(1024);
    expect(text).toMatch(/^line \d+ ü/);
    expect(text.trimEnd().split('\n').at(-1)).toMatch(/^line 299 /);
  });

  it('asks for fewer lines when the kubelet stopped before the newest one', async () => {
    const big = 'x'.repeat(Math.ceil(LOG_READ_BYTES / 100));
    const kube = new Kubelet([...Array.from({ length: 299 }, () => big), 'panic: the reason']);
    expect(await read(kube)).toBe('panic: the reason\n');
    expect(kube.tails).toEqual([300, 30]);
  });

  it('gives up shortening at one line', async () => {
    const kube = new Kubelet(['x'.repeat(2 * LOG_READ_BYTES)]);
    expect((await read(kube)).length).toBe(1024);
    expect(kube.tails.at(-1)).toBe(1);
  });
});
