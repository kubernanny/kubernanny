import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CATALOG } from './discovery/catalog';
import { componentsEn as en } from './i18n/components.en';

describe('docs/COMPONENTS.md', () => {
  it('lists every recognised component, so the docs never lag behind the catalog', () => {
    const doc = readFileSync(join(__dirname, '../../docs/COMPONENTS.md'), 'utf8');
    const missing = CATALOG.filter((e) => !doc.includes(`| \`${e.id}\` |`)).map((e) => e.id);
    expect(missing).toEqual([]);
  });

  it('describes them in English, with the words the app shows', () => {
    const doc = readFileSync(join(__dirname, '../../docs/COMPONENTS.md'), 'utf8');
    const other = CATALOG.filter((e) => {
      const text = (en as Record<string, unknown>)[`component.${e.id}`];
      return typeof text === 'string' && !doc.includes(`| ${text} |`);
    }).map((e) => e.id);
    expect(other).toEqual([]);
  });
});
