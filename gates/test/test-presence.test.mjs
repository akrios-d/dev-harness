import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkTestPresence, checkTestingEvidence } from '../test-presence.mjs';

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'tp-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test('angular: every screen folder needs viewmodel and page specs', (t) => {
  const page = { 'src/app/orders/orders.page.ts': '' };
  const missing = checkTestPresence(project(t, page), 'angular');
  assert.equal(missing.status, 'no-go');
  assert.equal(missing.findings.length, 2);
  const ok = checkTestPresence(project(t, { ...page, 'src/app/orders/orders.viewmodel.spec.ts': '', 'src/app/orders/orders.page.spec.ts': '' }), 'angular');
  assert.equal(ok.ok, true);
  assert.equal(checkTestPresence(project(t, { 'src/app/app.ts': '' }), 'angular').status, 'not-applicable');
  const flat = checkTestPresence(project(t, { ...page, 'src/app/orders/orders.page.spec.ts': '' }), 'angular');
  assert.match(flat.findings.join(), /orders\.viewmodel\.spec\.ts/);
});

const main = 'src/main/java/demo/orders';
const tst = 'src/test/java/demo/orders';
const mod = { [`${main}/application/UC.java`]: '', [`${main}/web/C.java`]: '' };
const layers = {
  [`${tst}/application/UCTest.java`]: '@ExtendWith(MockitoExtension.class) class UCTest { @Test void a() { var r = mock(Repo.class); } }',
  [`${tst}/web/CTest.java`]: 'class CTest { MockMvc mvc; @Test void a() {} }',
  'src/test/java/demo/ModularityTest.java': 'class M { @Test void v() { ApplicationModules.of(App.class).verify(); } }',
  'src/test/java/demo/ContractTest.java': 'class K { @Test void c() { read("openapi/orders.yaml"); } }',
};

test('java: modules need application, web, Modulith and (backend-owned) contract tests', (t) => {
  assert.equal(checkTestPresence(project(t, { ...mod, ...layers }), 'java', { contractTest: true }).ok, true);
  const none = checkTestPresence(project(t, mod), 'java', { contractTest: true });
  assert.equal(none.findings.length, 4);
  const noContract = { ...layers }; delete noContract['src/test/java/demo/ContractTest.java'];
  assert.equal(checkTestPresence(project(t, { ...mod, ...noContract }), 'java').ok, true);
  assert.match(checkTestPresence(project(t, { ...mod, ...noContract }), 'java', { contractTest: true }).findings.join(), /contract test/);
  const commented = { ...layers, [`${tst}/web/CTest.java`]: '// MockMvc @Test' };
  assert.match(checkTestPresence(project(t, { ...mod, ...commented }), 'java').findings.join(), /MockMvc/);
});

test('testing evidence needs command, result and happy/validation/error coverage', () => {
  const good = { status: 'go', command: 'mvn verify', result: '9 passed', coverage: { happy: 'a', validation: 'N/A: no input', error: 'b' } };
  assert.equal(checkTestingEvidence({ testing: good }).ok, true);
  for (const bad of [{ status: 'pending' }, { command: '' }, { result: '<r>' }, { coverage: { happy: 'a', error: 'b' } }]) {
    assert.equal(checkTestingEvidence({ testing: { ...good, ...bad } }).ok, false);
  }
});
