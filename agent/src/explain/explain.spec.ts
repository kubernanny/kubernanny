import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { de } from '../i18n/messages.de';
import { CORE_CHECKS } from '../modules/core';
import { INTEGRATIONS } from '../modules/integrations';
import { explainIssue, EXPLANATIONS } from './explain';

/** GitHub's heading ids, as the website makes them (website/build/markdown.ts). */
function anchors(markdown: string): Set<string> {
  return new Set(
    [...markdown.matchAll(/^#{2,4} (.+)$/gm)].map((m) =>
      m[1]
        .toLowerCase()
        .trim()
        .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
        .replace(/ /g, '-'),
    ),
  );
}

describe('issue explanations', () => {
  const checks = anchors(readFileSync(join(__dirname, '../../../docs/CHECKS.md'), 'utf8'));

  it('cover every core check and integration', () => {
    const ids = [...CORE_CHECKS, ...INTEGRATIONS].map((m) => m.id);
    expect(ids.filter((id) => !EXPLANATIONS[id])).toEqual([]);
  });

  it('point at sections that exist in docs/CHECKS.md', () => {
    const anchorsUsed = [...Object.values(EXPLANATIONS).map((e) => e.anchor), 'every-other-component'];
    expect(anchorsUsed.filter((a) => !checks.has(a))).toEqual([]);
  });

  it('use texts without parameters', () => {
    for (const { key } of Object.values(EXPLANATIONS)) {
      expect(typeof de[key]).toBe('string');
    }
  });

  it('keep an explanation the module set itself, and fall back to workload health for other components', () => {
    expect(explainIssue('traefik')).toMatchObject({ docs: 'checks#traefik-ingress-nginx-traefik-ingress-nginx' });
    const own = { $t: 'raw', p: { text: 'x' } } as never;
    expect(explainIssue('traefik', own).explain).toBe(own);
    expect(explainIssue('harbor').docs).toBe('checks#every-other-component');
  });
});
