import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { onCLS, onINP, onLCP } from 'web-vitals';
import { observabilityInterceptor } from './observability.interceptor';
import { Telemetry, TelemetryErrorHandler } from './telemetry';

vi.mock('web-vitals', () => ({ onCLS: vi.fn(), onINP: vi.fn(), onLCP: vi.fn() }));

describe('privacy-safe observability', () => {
  let http: HttpClient;
  let requests: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([observabilityInterceptor])),
        provideHttpClientTesting(),
        { provide: ErrorHandler, useClass: TelemetryErrorHandler },
      ],
    });
    http = TestBed.inject(HttpClient);
    requests = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    requests.verify();
    vi.restoreAllMocks();
  });

  it('creates opaque API correlation/trace context and preserves active traceparent', () => {
    http.get('/examples/1').subscribe();
    const first = requests.expectOne('/examples/1');
    expect(first.request.headers.get('X-Correlation-ID')).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.request.headers.get('traceparent')).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    const active = first.request.headers.get('traceparent')!;
    const correlation = first.request.headers.get('X-Correlation-ID');
    first.flush({});
    http.get('/examples/2', { headers: { traceparent: active } }).subscribe();
    const second = requests.expectOne('/examples/2');
    expect(second.request.headers.get('traceparent')).toBe(active);
    expect(second.request.headers.get('X-Correlation-ID')).not.toBe(correlation);
    second.flush({});
  });

  it('does not attach context to assets or untrusted origins', () => {
    for (const url of ['/i18n/en.json', 'https://untrusted.invalid/examples/1']) {
      http.get(url).subscribe();
      const request = requests.expectOne(url);
      expect(request.request.headers.has('X-Correlation-ID')).toBe(false);
      expect(request.request.headers.has('traceparent')).toBe(false);
      request.flush({});
    }
  });

  it('reports HTTP/global errors without their payload and preserves the HTTP failure', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let status: number | undefined;
    http.get('/examples/1').subscribe({ error: (error) => { status = error.status; } });
    requests.expectOne('/examples/1').flush({ nif: '123456789', token: 'synthetic-secret' },
      { status: 500, statusText: 'synthetic-sensitive-error' });
    expect(status).toBe(500);
    TestBed.inject(ErrorHandler).handleError(new Error('synthetic-sensitive-error'));
    expect(log).toHaveBeenCalledTimes(2);
    for (const call of log.mock.calls) expect(call).toEqual(['{"event":"frontend_error"}']);
  });

  it('registers basic vitals and emits only numeric name/value, never attribution', () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    TestBed.inject(Telemetry).startWebVitals();
    expect(onCLS).toHaveBeenCalledTimes(1);
    expect(onINP).toHaveBeenCalledTimes(1);
    expect(onLCP).toHaveBeenCalledTimes(1);
    vi.mocked(onCLS).mock.calls[0][0]({
      name: 'CLS', value: 0.1, delta: 0.1, rating: 'good',
      id: 'synthetic-sensitive-id', entries: [], navigationType: 'navigate',
    });
    expect(log).toHaveBeenCalledWith('{"event":"web_vital","name":"CLS","value":0.1}');
  });
});
