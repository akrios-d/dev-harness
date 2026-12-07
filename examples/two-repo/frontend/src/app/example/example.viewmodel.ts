import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DestroyRef } from '@angular/core';
import { IExampleModel, IExampleView } from './example.contracts';
import { Example, ExampleService } from './example.service';

type State = { kind: 'loading' } | { kind: 'ready'; value: Example } | { kind: 'notFound' } | { kind: 'error' };

@Injectable()
export class ExampleViewModel implements IExampleModel, IExampleView {
  private readonly service = inject(ExampleService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly state = signal<State>({ kind: 'loading' });

  readonly loading = computed(() => this.state().kind === 'loading');
  readonly notFound = computed(() => this.state().kind === 'notFound');
  readonly failed = computed(() => this.state().kind === 'error');
  readonly example = computed(() => {
    const state = this.state();
    return state.kind === 'ready' ? state.value : null;
  });
  readonly languages = ['en', 'pt'];

  load(id: string): void {
    this.state.set({ kind: 'loading' });
    this.service.get(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (value) => this.state.set({ kind: 'ready', value }),
      error: (e: HttpErrorResponse) => this.state.set({ kind: e.status === 404 ? 'notFound' : 'error' }),
    });
  }
}
