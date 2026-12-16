import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFrontendBusinessRules, checkFrontendBusinessRulesEvidence } from '../frontend-business-rules.mjs';

const harness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'frontend-rules-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  spawnSync('git', ['init', '-q', root]);
  writeFileSync(join(root, '.gitignore'), 'node_modules/\nprivate/\napplication-private.yaml\n');
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

test('flags business constants/defaults, formulas, numeric thresholds and validators with locations', (t) => {
  for (const source of [
    'const TAX_RATE = 0.21;',
    'readonly minimumAge: number = 18;',
    'readonly quantity = signal<number>(1);',
    'readonly defaultAmount = computed(() => 100);',
    'const defaults = { amount: 0 };',
    'return this.order().price * this.quantity();',
    'const result = this.amount() * 0.21;',
    'const result = 0.2 * balance;',
    'return age >= 18;',
    'return this.total() ?? 0;',
    'return Validators.max(100);',
    'return Validators.minLength(3);',
    'loading = false; const interestRate = 0.05;',
  ]) {
    const r = checkFrontendBusinessRules(project(t, { 'src/orders.viewmodel.ts': `// header\n${source}` }));
    assert.equal(r.ok, false, source);
    assert.match(r.findings.join('\n'), /src[/\\]orders.viewmodel.ts:2:/, source);
  }
});

test('scans services, pages, helpers and external/inline template expressions and constraints', (t) => {
  for (const [file, source] of [
    ['orders.service.ts', 'const creditLimit = 2000;'],
    ['orders.page.ts', 'return price * 1.2;'],
    ['helpers.ts', 'export const maximumQuantity = 10;'],
    ['orders.html', '<p>{{ price * quantity }}</p>'],
    ['orders.html', '@if (age() >= 18) { <p>{{ name }}</p> }'],
    ['orders.html', '<input [disabled]="balance < 100">'],
    ['orders.html', '<input min="18">'],
    ['orders.html', "<input [attr.max]='100'>"],
    ['orders.html', '<input [maxlength]="50">'],
    ['orders.page.ts', '@Component({template: `<p>{{ amount * 0.2 }}</p>`}) class Page {}'],
    ['orders.page.ts', '@Component({template: \'<input [max]="10">\'}) class Page {}'],
  ]) {
    assert.equal(checkFrontendBusinessRules(project(t, { [`src/${file}`]: source })).ok, false, source);
  }
});

test('allows backend bindings, presentation/formatting, UI state, status codes, counters and CSS', (t) => {
  const root = project(t, {
    'src/ui.viewmodel.ts': `
      // const taxRate = 0.2;
      /* const minimumAge = 18; */
      const help = "price * 3 and age >= 18";
      const loading = signal(false);
      const error = signal(null);
      const empty = computed(() => this.items().length === 0);
      const noPayments = computed(() => this.paymentIds().length === 0);
      const totalCount = 0;
      const notFound = e.status === 404;
      const failed = response.status >= 500;
      for (let index = 0; index < items.length; index++) { indexes.push(index + 1); }
      const totalPages = 1;
      const totalWidth = 100;
      const taxLabelWidth = 200;
      const size = totalWidth * 2;
      const amountLabel = amount.toFixed(2);
      const formatted = formatNumber(price, 'en', '1.2-2');
      const minimumAge = constraints.minimumAge;
      const total = response.total;
      const validation = Validators.max(constraints.maximum);
      const amount = response.defaults.amount;
    `,
    'src/ui.page.ts': `@Component({styles: ['.amount { width: 100px; }'],
      template: '<span>{{ amount | currency:"USD":"symbol":"1.2-2" }}</span>'}) class UI {}`,
    'src/ui.html': `<!-- {{ price * 3 }} -->
      <div style="width: 100px" [style.height.px]="40" [style.width.px]="totalWidth * 2">
        {{ price | number:'1.2-2' }} {{ total }} {{ t('age18') }}
        <input [min]="constraints.minimum" [value]="defaults.amount">
        @for (item of items(); track $index) { {{ $index + 1 }} }
      </div>`,
    'src/ui.css': '.amount { width: 100px; }',
  });
  assert.deepEqual(checkFrontendBusinessRules(root).findings, []);
});

test('excludes conventional generated paths/files, specs and declarations', (t) => {
  const files = Object.fromEntries([
    'src/generated/api.ts', 'src/api-client/model.ts', 'src/__generated__/api.ts',
    'src/orders.spec.ts', 'src/orders.test.ts', 'src/orders.generated.ts',
    'src/model.g.ts', 'src/types.d.ts', 'src/__tests__/fixture.ts',
  ].map((file) => [file, 'const taxRate = 0.2;']));
  assert.equal(checkFrontendBusinessRules(project(t, files)).ok, true);
});

test('documents heuristic blind spots rather than claiming semantic detection', (t) => {
  const r = checkFrontendBusinessRules(project(t, { 'src/orders.viewmodel.ts': `
    const canCreate = user.role === 'admin';
    const result = helper(a, b);
    const x = 0.21;
  ` }));
  assert.equal(r.ok, true);
});

test('evidence requires a passing result, execution evidence and an approved contract reference', () => {
  const good = { status: 'go', evidence: 'node gates/frontend-business-rules.mjs: PASS, log 1', contract: 'approved example.yaml v1.0.0, model PR' };
  assert.equal(checkFrontendBusinessRulesEvidence({ frontendBusinessRules: good }).ok, true);
  for (const entry of [undefined, {}, { ...good, status: 'no-go' }, { ...good, status: 'pending' },
    { ...good, status: 'not-applicable' }, { ...good, evidence: ' ' }, { ...good, contract: '<spec>' }]) {
    assert.equal(checkFrontendBusinessRulesEvidence({ frontendBusinessRules: entry }).ok, false);
  }
});

test('CLI reports pass/fail; runner enforces actual code and recorded evidence in either layout', (t) => {
  const root = project(t, {
    ...Object.fromEntries(['observability.interceptor.ts', 'telemetry.ts', 'app.config.ts'].map((file) => [
      `src/${file}`, readFileSync(join(harness, 'examples/frontend/src/app', file), 'utf8'),
    ])),
    'src/orders.service.ts': 'const total = response.total;',
    'public/i18n/en.json': '{"total":"Total"}',
    'package.json': JSON.stringify({ scripts: Object.fromEntries(
      ['lint', 'test', 'build', 'generate:contracts'].map((name) => [name, 'node -e "" --'])) }),
  });
  mkdirSync(join(root, 'node_modules/@team/contracts'), { recursive: true });
  const cli = () => spawnSync(process.execPath, [join(harness, 'gates/frontend-business-rules.mjs')], { cwd: root, encoding: 'utf8' });
  assert.equal(cli().status, 0);
  const record = {
    codingGuidelines: { assumptions: [], successCriteria: ['display backend total'], scopeReview: 'UI bindings only', unverified: [] },
    checks: [{ command: 'npm test', status: 'go', evidence: 'log' }],
    acCoverage: { 'AC-01': { status: 'go', tests: ['display total'] } },
    frontendBusinessRules: { status: 'go', evidence: 'lexical gate log', contract: 'approved example.yaml v1.0.0' },
    testing: { status: 'go', command: 'npm test', result: '3 passed', coverage: { happy: 'AC-01', validation: 'N/A: none', error: 'AC-02' } },
    observability: { status: 'go', evidence: 'observability: PASS log', signals: 'runtime checks log', privacy: 'payload inspection log' },
    sensitiveIntegrations: { status: 'go', evidence: 'sensitive-data PASS log; generic ports/mocks/private ignores verified' },
    visualFidelity: { status: 'not-applicable', reason: 'no UI screens in this fixture', evidence: 'n/a', reference: 'n/a', report: 'n/a', screens: ['none'] },
  };
  const run = (mode) => spawnSync(process.execPath, [join(harness, 'gates/run.mjs'),
    '--stack', 'angular', '--contracts-mode', mode, '--record', 'run.json'], { cwd: root, encoding: 'utf8' });
  for (const mode of ['repo', 'backend']) {
    writeFileSync(join(root, 'run.json'), JSON.stringify(record));
    const result = run(mode);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /PASS frontend-business-rules-evidence/);
    writeFileSync(join(root, 'run.json'), JSON.stringify({ ...record, sensitiveIntegrations: undefined }));
    const missingSensitive = run(mode);
    assert.equal(missingSensitive.status, 1);
    assert.match(missingSensitive.stdout, /FAIL sensitive-integrations-evidence/);
    writeFileSync(join(root, 'run.json'), JSON.stringify({ ...record, observability: undefined }));
    const missingObservability = run(mode);
    assert.equal(missingObservability.status, 1);
    assert.match(missingObservability.stdout, /FAIL observability-evidence/);
    writeFileSync(join(root, 'run.json'), JSON.stringify({ ...record, frontendBusinessRules: undefined }));
    const missing = run(mode);
    assert.equal(missing.status, 1, missing.stdout + missing.stderr);
    assert.match(missing.stdout, /FAIL frontend-business-rules-evidence/);
  }
  writeFileSync(join(root, 'run.json'), JSON.stringify(record));
  writeFileSync(join(root, 'src/orders.service.ts'), 'const taxRate = 0.2;');
  assert.equal(cli().status, 1);
  const badCode = run('repo');
  assert.equal(badCode.status, 1);
  assert.match(badCode.stdout, /FAIL frontend-business-rules\n/);
});
