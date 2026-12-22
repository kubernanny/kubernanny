import { describe, expect, it } from 'vitest';

import { qrPath } from './qr-path';

const LINK = `kubernanny://pair?url=https%3A%2F%2Fkubernanny.example.com&code=ABCDE23456&name=homelab&key=${'a'.repeat(43)}`;

/** The dark modules a path covers, as "x,y". */
function darkModules(path: string): Set<string> {
  const dark = new Set<string>();
  for (const [, x, y, width] of path.matchAll(/M(\d+) (\d+)h(\d+)v1/g)) {
    for (let i = 0; i < Number(width); i++) {
      dark.add(`${Number(x) + i},${y}`);
    }
  }
  return dark;
}

describe('qrPath', () => {
  it('draws the three finder patterns inside a quiet zone of four', () => {
    const { viewBox, path } = qrPath(LINK);
    const size = Number(viewBox.split(' ')[2]);
    const dark = darkModules(path);

    expect((size - 8 - 17) % 4).toBe(0);
    for (const [left, top] of [
      [4, 4],
      [size - 11, 4],
      [4, size - 11],
    ]) {
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 7; x++) {
          const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
          expect(dark.has(`${left + x},${top + y}`)).toBe(ring !== 2);
        }
      }
    }
    for (const module of dark) {
      for (const at of module.split(',').map(Number)) {
        expect(at).toBeGreaterThanOrEqual(4);
        expect(at).toBeLessThan(size - 4);
      }
    }
  });

  it('draws another code for another link', () => {
    expect(qrPath(LINK).path).not.toBe(qrPath(LINK.replace('23456', '65432')).path);
  });
});
