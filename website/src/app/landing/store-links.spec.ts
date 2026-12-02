import { describe, expect, it } from 'vitest';

import { appsWhere, storeLinks } from './stores';

describe('store links', () => {
  it('shows no store button while no store URL is set', () => {
    expect(storeLinks({ appStore: '', googlePlay: '' })).toEqual([]);
    expect(appsWhere({ appStore: '', googlePlay: '' })).toContain('on their way to the App Store and Google Play');
  });

  it('shows a button only for the stores that are live', () => {
    const one = { appStore: 'https://apps.apple.com/app/id1', googlePlay: '' };
    expect(storeLinks(one)).toEqual([{ label: 'App Store', url: 'https://apps.apple.com/app/id1' }]);
    expect(appsWhere(one)).toBe('The iPhone app is in the App Store; the Android app is on its way to Google Play.');
  });

  it('names both stores once both are live', () => {
    const both = { appStore: 'https://a', googlePlay: 'https://p' };
    expect(storeLinks(both).map((s) => s.label)).toEqual(['App Store', 'Google Play']);
    expect(appsWhere(both)).toBe('The iPhone and Android apps are in the App Store and on Google Play.');
  });
});
