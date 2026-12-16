import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clientRuleDocs, CLIENT_RULES_DIR } from '../lib/client-rules.mjs';

function project(t, docs) {
  const root = mkdtempSync(join(tmpdir(), 'client-rules-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, CLIENT_RULES_DIR), { recursive: true });
  writeFileSync(join(root, CLIENT_RULES_DIR, 'README.md'), '# placeholder\n');
  for (const [name, text] of Object.entries(docs)) writeFileSync(join(root, CLIENT_RULES_DIR, name), text);
  return root;
}
const doc = (appliesTo, title = 'Fictitious naming guide') => `---\ntitle: ${title}\napplies-to: ${appliesTo}\nsource: demo\ndate: 2026-01-01\n---\nbody\n`;

test('no references (or only the README) means no client rules and no failure', (t) => {
  assert.deepEqual(clientRuleDocs(project(t, {}), 'frontend'), []);
  assert.deepEqual(clientRuleDocs(mkdtempSync(join(tmpdir(), 'client-rules-empty-')), 'frontend'), []);
});

test('documents are filtered by applies-to role, with all as wildcard, and expose references only', (t) => {
  const root = project(t, { 'a.md': doc('frontend, reviewer'), 'b.md': doc('backend', 'Backend only'), 'c.md': doc('all', 'Everyone'), 'd.md': '---\ntitle: No applies\n---\n' });
  assert.deepEqual(clientRuleDocs(root, 'frontend').map((d) => d.title), ['Fictitious naming guide', 'Everyone', 'No applies']);
  assert.deepEqual(clientRuleDocs(root, 'reviewer').map((d) => d.path), [`${CLIENT_RULES_DIR}/a.md`, `${CLIENT_RULES_DIR}/c.md`, `${CLIENT_RULES_DIR}/d.md`]);
  const [first] = clientRuleDocs(root, 'frontend');
  assert.match(first.sha256, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(first).includes('body'), false);
});

test('unknown roles and missing titles are rejected instead of silently ignored', (t) => {
  assert.throws(() => clientRuleDocs(project(t, { 'x.md': doc('designers') }), 'frontend'), /unknown role/);
  assert.throws(() => clientRuleDocs(project(t, { 'x.md': '---\napplies-to: all\n---\n' }), 'frontend'), /needs a title/);
});
