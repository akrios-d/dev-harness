import { Routes } from '@angular/router';
import { ExamplePage } from './example/example.page';

export const routes: Routes = [
  { path: 'examples/:id', component: ExamplePage },
  { path: '', pathMatch: 'full', redirectTo: 'examples/1' },
];
