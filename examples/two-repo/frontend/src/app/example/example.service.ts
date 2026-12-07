import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { example } from '@team/contracts';

export type Example = example.components['schemas']['Example'];

@Injectable({ providedIn: 'root' })
export class ExampleService {
  private readonly http = inject(HttpClient);

  get(id: string) {
    return this.http.get<Example>(`/examples/${encodeURIComponent(id)}`);
  }
}
