import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Injectable } from '@angular/core';
import { provideTransloco, TranslocoLoader } from '@jsverse/transloco';
import { ExamplePage } from './example.page';

const en = { example: { heading: 'Example details', loading: 'Loading', notFound: 'Not found', error: 'Error', idLabel: 'Identifier', nameLabel: 'Name', language: 'Language' } };

@Injectable()
class TestLoader implements TranslocoLoader {
  getTranslation() {
    return Promise.resolve(en);
  }
}

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideTransloco({
        config: { availableLangs: ['en'], defaultLang: 'en' },
        loader: TestLoader,
      }),
    ],
  });
  const fixture = TestBed.createComponent(ExamplePage);
  const http = TestBed.inject(HttpTestingController);
  return { fixture, http };
}

describe('ExamplePage', () => {
  // example/read-an-example/existing-id
  it('shows the example returned by the API', async () => {
    const { fixture, http } = setup();
    http.expectOne('/examples/').flush({ id: '1', name: 'First example' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('First example');
  });

  // example/read-an-example/unknown-id
  it('shows a not-found message on 404', async () => {
    const { fixture, http } = setup();
    http.expectOne('/examples/').flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Not found');
  });
});
