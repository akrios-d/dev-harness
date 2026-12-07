import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { IExampleController, IExampleModel, IExampleView } from './example.contracts';
import { ExampleViewModel } from './example.viewmodel';

@Component({
  selector: 'app-example-page',
  imports: [TranslocoDirective],
  providers: [ExampleViewModel],
  templateUrl: './example.page.html',
})
export class ExamplePage implements IExampleView, IExampleController {
  private readonly vm: IExampleModel & IExampleView = inject(ExampleViewModel);
  private readonly transloco = inject(TranslocoService);

  readonly loading = this.vm.loading;
  readonly notFound = this.vm.notFound;
  readonly failed = this.vm.failed;
  readonly example = this.vm.example;
  readonly languages = this.vm.languages;

  constructor() {
    const id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
    this.vm.load(id);
  }

  setLanguage(lang: string): void {
    this.transloco.setActiveLang(lang);
  }
}
