/**
 * The languages of the landing page. The docs and the legal pages are English
 * only, and so are the header and the footer around them.
 */
export type Lang = 'en' | 'de';

/** The landing page of each language. */
export const HOME: Record<Lang, string> = { en: '/', de: '/de' };

function pathOf(url: string): string {
  return url.split(/[?#]/)[0]!;
}

export function langOf(url: string): Lang {
  return pathOf(url) === HOME.de ? 'de' : 'en';
}

/** The same page in the other language, where there is one. */
export function otherLanguage(url: string): { lang: Lang; label: string; route: string } | undefined {
  switch (pathOf(url)) {
    case HOME.en:
      return { lang: 'de', label: 'Deutsch', route: HOME.de };
    case HOME.de:
      return { lang: 'en', label: 'English', route: HOME.en };
    default:
      return undefined;
  }
}
