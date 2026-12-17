import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ExampleViewModel } from './example.viewmodel';

function setup() {
  TestBed.configureTestingModule({ providers: [ExampleViewModel, provideHttpClient(), provideHttpClientTesting()] });
  return { vm: TestBed.inject(ExampleViewModel), http: TestBed.inject(HttpTestingController) };
}

describe('ExampleViewModel', () => {
  // example/read-an-example/existing-id
  it('starts loading and exposes the example on success', () => {
    const { vm, http } = setup();
    vm.load('1');
    expect(vm.loading()).toBe(true);
    http.expectOne('/examples/1').flush({ id: '1', name: 'First example' });
    expect(vm.loading()).toBe(false);
    expect(vm.example()?.name).toBe('First example');
  });

  // example/read-an-example/unknown-id
  it('maps 404 to notFound', () => {
    const { vm, http } = setup();
    vm.load('x');
    http.expectOne('/examples/x').flush(null, { status: 404, statusText: 'Not Found' });
    expect(vm.notFound()).toBe(true);
    expect(vm.failed()).toBe(false);
  });

  it('maps other failures to the error state without leaking details', () => {
    const { vm, http } = setup();
    vm.load('1');
    http.expectOne('/examples/1').flush(null, { status: 500, statusText: 'Server Error' });
    expect(vm.failed()).toBe(true);
    expect(vm.example()).toBeNull();
  });

  it('encodes the identifier before calling the API', () => {
    const { vm, http } = setup();
    vm.load('a/b');
    http.expectOne('/examples/a%2Fb').flush({ id: 'a/b' });
  });
});
