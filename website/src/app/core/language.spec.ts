import { describe, expect, it } from 'vitest';

import { langOf, otherLanguage } from './language';

describe('language', () => {
  it('is German only on the German landing page', () => {
    expect(langOf('/de')).toBe('de');
    expect(langOf('/de#install')).toBe('de');
    expect(langOf('/')).toBe('en');
    expect(langOf('/docs/deadman')).toBe('en');
  });

  it('links the two landing pages, and offers nothing where there is no translation', () => {
    expect(otherLanguage('/')?.route).toBe('/de');
    expect(otherLanguage('/#install')?.route).toBe('/de');
    expect(otherLanguage('/de?from=post')?.route).toBe('/');
    expect(otherLanguage('/docs')).toBeUndefined();
  });
});
