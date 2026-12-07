import { HttpInterceptorFn } from '@angular/common/http';
import { ErrorHandler, inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

export const observabilityInterceptor: HttpInterceptorFn = (req, next) => {
  const url = new URL(req.url, window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/examples/')) {
    return next(req);
  }
  const errors = inject(ErrorHandler);
  const traceId = crypto.randomUUID().replaceAll('-', '');
  const spanId = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
  return next(req.clone({
    setHeaders: {
      'X-Correlation-ID': crypto.randomUUID(),
      'traceparent': req.headers.get('traceparent') ?? `00-${traceId}-${spanId}-01`,
    },
  })).pipe(catchError((error: unknown) => {
    errors.handleError(error);
    return throwError(() => error);
  }));
};
