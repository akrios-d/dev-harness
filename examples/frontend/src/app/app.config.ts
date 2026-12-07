import { provideHttpClient, withInterceptors, withXsrfConfiguration } from '@angular/common/http';
import { ApplicationConfig, ErrorHandler, inject, isDevMode, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { routes } from './app.routes';
import { credentialsInterceptor } from './credentials.interceptor';
import { TranslocoHttpLoader } from './transloco-loader';
import { observabilityInterceptor } from './observability.interceptor';
import { Telemetry, TelemetryErrorHandler } from './telemetry';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: ErrorHandler, useClass: TelemetryErrorHandler },
    provideAppInitializer(() => inject(Telemetry).startWebVitals()),
    provideRouter(routes),
    // Auth, when present, is a backend session cookie: send it and echo the XSRF token.
    provideHttpClient(withInterceptors([credentialsInterceptor, observabilityInterceptor]), withXsrfConfiguration({ cookieName: 'XSRF-TOKEN', headerName: 'X-XSRF-TOKEN' })),
    provideTransloco({
      config: {
        availableLangs: ['en', 'pt'],
        defaultLang: 'en',
        fallbackLang: 'en',
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),
  ],
};
