import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkContractFlow } from '../contract-flow.mjs';

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'contract-flow-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const good = {
  'src/orders/orders.contracts.ts': `export interface IOrdersModel { load(): void; }
    export interface IOrdersView { readonly loading: Signal<boolean>; }
    export interface IOrdersController { reload(): void; }`,
  'src/orders/orders.viewmodel.ts': `import { IOrdersModel, IOrdersView } from './orders.contracts';
    export class OrdersViewModel implements IOrdersView, IOrdersModel {}`,
  'src/orders/orders.page.ts': `import { IOrdersView, IOrdersController } from './orders.contracts';
    @Component({templateUrl: './orders.html'})
    export class OrdersPage implements IOrdersController, IOrdersView {}`,
  'src/orders/orders.html': `<!-- HTTP words and comparisons in copy are harmless -->
    @if (loading()) { <p>{{ t('orders.loading') }}</p> }
    @for (order of orders(); track order.id) { <button (click)="remove(order.id)">{{ order.name }}</button> }`,
};

test('accepts prefixed ports, either implements order, binding templates and ignores comments/strings', (t) => {
  const root = project(t, { ...good, 'src/shared.ts': `@Component({template: 'fetch and signal'}) class Card {}`,
    'src/generated/bad.page.ts': '@Component({}) class Generated {}' });
  const r = checkContractFlow(root);
  assert.equal(r.name, 'contract-flow');
  assert.equal(r.ok, true);
  assert.equal(r.status, 'go');
  assert.deepEqual(r.notApplicable, ['src/shared.ts']);
  assert.equal(r.screens.length, 1);
});

test('non-screen components explicitly return not-applicable', (t) => {
  const r = checkContractFlow(project(t, { 'src/app.ts': "@Component({template: '<router-outlet />'}) class App {}" }));
  assert.equal(r.status, 'not-applicable');
  assert.equal(r.notApplicable.length, 1);
});

test('screens require real ports and both implementation contracts', (t) => {
  const missing = checkContractFlow(project(t, { 'src/orders/orders.page.ts': good['src/orders/orders.page.ts'] }));
  assert.match(missing.findings.join('\n'), /requires sibling/);
  const empty = checkContractFlow(project(t, { ...good, 'src/orders/orders.contracts.ts': 'export interface IView {}' }));
  assert.match(empty.findings.join('\n'), /non-empty/);
  const wrong = checkContractFlow(project(t, { ...good,
    'src/orders/orders.viewmodel.ts': "import { IOrdersView } from './orders.contracts'; class VM implements IOrdersView {}" }));
  assert.match(wrong.findings.join('\n'), /viewmodel must implement/);
});

test('rejects component data access, state mutations and template transformations', (t) => {
  const bad = { ...good, 'src/orders/orders.page.ts': good['src/orders/orders.page.ts'].replace('{}',
    '{ private api = inject(OrdersService); value = signal(0); load() { fetch("/x").then(x => x); } }'),
  'src/orders/orders.html': '@if (orders().length > 0 && !loading()) { {{ orders().filter(active) }} }' };
  const r = checkContractFlow(project(t, bad));
  assert.equal(r.ok, false);
  assert.match(r.findings.join('\n'), /HTTP\/data/);
  assert.match(r.findings.join('\n'), /data services/);
  assert.match(r.findings.join('\n'), /mutable\/derived/);
  assert.match(r.findings.join('\n'), /template must bind/);
});

test('detects eager and lazy route targets without page suffix; ignores spec files', (t) => {
  const root = project(t, {
    'src/app.routes.ts': `import { Orders } from './orders/orders.component';
      const routes = [{ component: Orders }, { loadComponent: () => import('./lazy/lazy').then(m => m.Lazy) }];`,
    'src/orders/orders.component.ts': '@Component({template: ""}) class Orders {}',
    'src/lazy/lazy.ts': '@Component({template: ""}) class Lazy {}',
    'src/test.spec.ts': '@Component({}) class Stub {}',
  });
  const r = checkContractFlow(root);
  assert.equal(r.screens.length, 2);
  assert.equal(r.findings.length, 2);
});

test('inline templates and aliases of eager route component imports are checked', (t) => {
  const r = checkContractFlow(project(t, { ...good,
    'src/orders/orders.page.ts': good['src/orders/orders.page.ts'].replace("templateUrl: './orders.html'", "template: `{{ data().map(transform) }}`") }));
  assert.match(r.findings.join('\n'), /inline template/);
});

test('supports inherited ports, nested member types, token injection and async action delegation', (t) => {
  const r = checkContractFlow(project(t, { ...good,
    'src/orders/orders.contracts.ts': good['src/orders/orders.contracts.ts'].replace(
      'interface IOrdersView { readonly loading: Signal<boolean>; }',
      'interface IOrdersView extends ISharedView { readonly params: { id: string }; }'),
    'src/orders/orders.page.ts': good['src/orders/orders.page.ts'].replace('{}',
      '{ private vm = inject(ORDERS_MODEL_VIEW); async reload() { await this.vm.load(); } }'),
  }));
  assert.equal(r.ok, true);
});

test('inherited view ports need not redeclare shared state; type-only model references are not HTTP access', (t) => {
  const r = checkContractFlow(project(t, { ...good,
    'src/orders/orders.contracts.ts': good['src/orders/orders.contracts.ts'].replace(
      'interface IOrdersView { readonly loading: Signal<boolean>; }', 'interface IOrdersView extends ISharedView {}'),
    'src/orders/orders.page.ts': "import type { Order } from '@team/contracts';\n" + good['src/orders/orders.page.ts'],
  }));
  assert.equal(r.ok, true);
});

test('flat layout and several screens in one folder fail; folder-per-screen passes', (t) => {
  const flat = Object.fromEntries(Object.entries(good).map(([k, v]) => [k.replace('orders/', ''), v]));
  const r = checkContractFlow(project(t, flat));
  assert.equal(r.status, 'no-go');
  assert.match(r.findings.join('\n'), /flat layout is a failure.*orders\/orders\.page\.ts/);
  const shared = checkContractFlow(project(t, { ...good, 'src/orders/billing.page.ts': good['src/orders/orders.page.ts'] }));
  assert.match(shared.findings.join('\n'), /billing\.page\.ts: flat layout/);
});

test('example eslint configs keep use-lifecycle-interface explicitly active', async () => {
  const { readFileSync } = await import('node:fs');
  for (const dir of ['examples/frontend', 'examples/two-repo/frontend']) {
    const text = readFileSync(new URL(`../../${dir}/eslint.config.js`, import.meta.url), 'utf8');
    assert.match(text, /'@angular-eslint\/use-lifecycle-interface':\s*'error'/, dir);
  }
});
