import { Signal } from '@angular/core';
import { Example } from './example.service';

export interface IExampleModel {
  load(id: string): void;
}

export interface IExampleView {
  readonly loading: Signal<boolean>;
  readonly notFound: Signal<boolean>;
  readonly failed: Signal<boolean>;
  readonly example: Signal<Example | null>;
  readonly languages: readonly string[];
}

export interface IExampleController {
  setLanguage(lang: string): void;
}
