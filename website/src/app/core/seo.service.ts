import { DOCUMENT, inject, Injectable } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';

import { SITE } from '../../site.config';
import { HOME, type Lang } from './language';

export interface PageMeta {
  /** Page title without the site name; omit for the home page. */
  title?: string;
  /** The whole title, for a landing page that does not use the site's. */
  fullTitle?: string;
  description: string;
  /** Route of the page, e.g. `/docs/protocol`. */
  path: string;
  noindex?: boolean;
  /** Language of the page; English when omitted. */
  lang?: Lang;
  type?: 'website' | 'article';
  /** Structured data (schema.org) for the page, written as one JSON-LD block. */
  jsonLd?: Record<string, unknown>;
}

/** Title, description, canonical URL and Open Graph / Twitter tags per page. */
@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);

  set(page: PageMeta): void {
    const fullTitle = page.fullTitle ?? (page.title ? `${page.title} · ${SITE.name}` : SITE.title);
    const lang = page.lang ?? 'en';
    const url = SITE.url + (page.path === '/' ? '/' : page.path);
    const image = SITE.url + SITE.ogImage;

    this.title.setTitle(fullTitle);
    const tags: [string, string, 'name' | 'property'][] = [
      ['description', page.description, 'name'],
      ['robots', page.noindex ? 'noindex' : 'index, follow', 'name'],
      ['og:type', page.type ?? 'website', 'property'],
      ['og:locale', lang === 'de' ? 'de_DE' : 'en_US', 'property'],
      ['og:site_name', SITE.name, 'property'],
      ['og:title', fullTitle, 'property'],
      ['og:description', page.description, 'property'],
      ['og:url', url, 'property'],
      ['og:image', image, 'property'],
      ['og:image:width', '1200', 'property'],
      ['og:image:height', '630', 'property'],
      ['og:image:alt', SITE.pitch, 'property'],
      ['twitter:card', 'summary_large_image', 'name'],
      ['twitter:title', fullTitle, 'name'],
      ['twitter:description', page.description, 'name'],
      ['twitter:image', image, 'name'],
    ];
    for (const [key, content, attr] of tags) {
      this.meta.updateTag({ [attr]: key, content }, `${attr}="${key}"`);
    }
    this.document.documentElement.lang = lang;
    this.canonical(url);
    this.alternates(page.path);
    this.structuredData(page.jsonLd);
  }

  /** One JSON-LD block per page; a page without data removes the previous page's. */
  private structuredData(data: Record<string, unknown> | undefined): void {
    const head = this.document.head;
    let script = head.querySelector<HTMLScriptElement>('script#structured-data');
    if (!data) {
      script?.remove();
      return;
    }
    if (!script) {
      script = this.document.createElement('script');
      script.setAttribute('id', 'structured-data');
      script.setAttribute('type', 'application/ld+json');
      head.appendChild(script);
    }
    // `<` escaped, so no text in the data can close the script element.
    script.textContent = JSON.stringify(data).replace(/</g, '\\u003c');
  }

  /** Tells search engines that the landing page exists in both languages. */
  private alternates(path: string): void {
    const head = this.document.head;
    head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((link) => link.remove());
    if (path !== HOME.en && path !== HOME.de) {
      return;
    }
    for (const [hreflang, route] of [...Object.entries(HOME), ['x-default', HOME.en] as const]) {
      const link = this.document.createElement('link');
      link.setAttribute('rel', 'alternate');
      link.setAttribute('hreflang', hreflang);
      link.setAttribute('href', SITE.url + route);
      head.appendChild(link);
    }
  }

  private canonical(url: string): void {
    const head = this.document.head;
    let link = head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = this.document.createElement('link');
      link.setAttribute('rel', 'canonical');
      head.appendChild(link);
    }
    link.setAttribute('href', url);
  }
}
