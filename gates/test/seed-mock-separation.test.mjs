import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSeedMockSeparation } from '../seed-mock-separation.mjs';

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'seed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
const base = 'src/main/java/demo/orders/infrastructure';

test('accepts profile-gated seed and mock classes in their packages', (t) => {
  const r = checkSeedMockSeparation(project(t, {
    [`${base}/mock/MockStore.java`]: '@Profile("!private") class MockStore {}',
    [`${base}/seed/OrderSeed.java`]: '@Profile("seed") class OrderSeed {}',
    [`${base}/JdbcStoreAdapter.java`]: 'class JdbcStoreAdapter {}',
  }));
  assert.equal(r.ok, true);
});

test('flags seed/mock classes mixed with real adapters and unprofiled seed classes', (t) => {
  const r = checkSeedMockSeparation(project(t, {
    [`${base}/MockStore.java`]: '@Profile("x") class MockStore {}',
    'src/main/java/demo/DemoData.java': 'class DemoData {}',
    [`${base}/seed/OrderSeed.java`]: '// @Profile("seed")\nclass OrderSeed {}',
    'src/test/java/demo/MockHelper.java': 'class MockHelper {}',
  }));
  assert.equal(r.findings.length, 3);
  assert.match(r.findings.join('\n'), /MockStore.*infrastructure\/seed or/);
  assert.match(r.findings.join('\n'), /OrderSeed.*@Profile/);
});
