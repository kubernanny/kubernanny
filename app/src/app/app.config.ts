import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  provideRouter,
  RouteReuseStrategy,
  withComponentInputBinding,
  withHashLocation,
} from '@angular/router';
import {
  IonicRouteStrategy,
  provideIonicAngular,
  ToastController,
} from '@ionic/angular/standalone';

import { routes } from './app.routes';
import { ReadableToastController } from './core/readable-toasts';
import { provideI18n } from './i18n/provide-i18n';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withFetch()),
    // Hash routes: the agent serves the web UI as plain static files, no fallback needed.
    provideRouter(routes, withComponentInputBinding(), withHashLocation()),
    // One page per cluster: with Angular's own strategy /c/a became /c/b in place, with a's tab and dashboards.
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideIonicAngular({}),
    // Readable toasts everywhere: contrast, duration by length, a close button (core/readable-toasts.ts).
    { provide: ToastController, useClass: ReadableToastController },
    provideI18n(),
  ],
};
