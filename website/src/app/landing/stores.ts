import { SITE, StoreUrls } from '../../site.config';

/** The store buttons for every store whose URL is set in `SITE.stores`, in a fixed order. */
export function storeLinks(stores: StoreUrls = SITE.stores): { label: string; url: string }[] {
  return [
    { label: 'App Store', url: stores.appStore },
    { label: 'Google Play', url: stores.googlePlay },
  ].filter((s) => s.url !== '');
}

/** Where the phone apps are, for the FAQ: on their way until `SITE.stores` names a store page. */
export function appsWhere(stores: StoreUrls = SITE.stores): string {
  const live = storeLinks(stores).map((s) => s.label);
  if (live.length === 0) {
    return 'The iPhone and Android apps are on their way to the App Store and Google Play.';
  }
  if (live.length === 2) {
    return 'The iPhone and Android apps are in the App Store and on Google Play.';
  }
  return live[0] === 'App Store'
    ? 'The iPhone app is in the App Store; the Android app is on its way to Google Play.'
    : 'The Android app is on Google Play; the iPhone app is on its way to the App Store.';
}
