import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Example, ExampleService } from './example.service';

type State = { kind: 'loading' } | { kind: 'ready'; value: Example } | { kind: 'notFound' } | { kind: 'error' };

@Component({
  selector: 'app-example-page',
  imports: [TranslocoDirective],
  templateUrl: './example.page.html',
})
export class ExamplePage {
  private readonly service = inject(ExampleService);
  private readonly transloco = inject(TranslocoService);

  protected readonly state = signal<State>({ kind: 'loading' });
  protected readonly languages = ['en', 'pt'];

  constructor() {
    const id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
    this.service.get(id).subscribe({
      next: (value) => this.state.set({ kind: 'ready', value }),
      error: (e: HttpErrorResponse) => this.state.set({ kind: e.status === 404 ? 'notFound' : 'error' }),
    });
  }

  protected setLanguage(lang: string) {
    this.transloco.setActiveLang(lang);
  }
}
