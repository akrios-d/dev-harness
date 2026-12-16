import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dsLookup } from '../ds-lookup.mjs';

const script = resolve(dirname(fileURLToPath(import.meta.url)), '../ds-lookup.mjs');
const catalog = { components: [
  { name: 'button', selector: 'button[demo-button]', class: 'DemoButtonComponent', inputs: [{ name: 'variant', values: ['primary', 'ghost'] }, { name: 'label', required: true }] },
  { name: 'card', selector: 'demo-card', class: 'DemoCardComponent', inputs: [], deprecated: 'use panel' },
] };
const screens = (...pieces) => ({ screens: [{ id: 'order', pieces }] });
const run = (pieces, locals = new Map()) => dsLookup({ catalog, screens: screens(...pieces), locals, packageName: '@demo/ui' });

test('classifies pieces as provided, local, to build or pending', () => {
  const r = run([
    { name: 'button', inputs: ['label'], variant: 'primary' },
    { name: 'order-summary', selector: 'app-order-summary' },
    { name: 'timeline' },
    { name: 'hero', designDecision: 'which illustration?' },
  ], new Map([['appordersummary', 'app-order-summary']]));
  const [s] = r.screens;
  assert.equal(r.ok, true);
  assert.deepEqual(s.provided.map((p) => p.piece), ['button']);
  assert.deepEqual(s.local.map((p) => p.piece), ['order-summary']);
  assert.deepEqual(s.toBuild.map((p) => p.piece), ['timeline']);
  assert.deepEqual(s.pending.map((p) => p.piece), ['hero']);
});

test('checks inputs, required inputs, variants and deprecation against the catalog', () => {
  const r = run([{ name: 'button', inputs: ['colour'], variant: 'neon' }, { name: 'card' }]);
  const errors = r.errors.join('\n');
  assert.match(errors, /input "colour" is not in the catalog/);
  assert.match(errors, /required input "label"/);
  assert.match(errors, /variant "neon"/);
  assert.match(r.warnings.join('\n'), /order\/card: deprecated: use panel/);
  assert.equal(r.ok, false);
});

test('building something the Design System provides is an error unless notInDs states why', () => {
  assert.match(run([{ name: 'card', build: true }]).errors.join(), /duplicates the Design System component card/);
  const r = run([{ name: 'card', build: true, notInDs: 'needs a media slot the DS lacks' }]);
  assert.equal(r.ok, true);
  assert.equal(r.screens[0].toBuild.length, 1);
});

test('cli reads the package catalog from the project, writes gaps and needs a configured package', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'ds-lookup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'node_modules/@demo/ui'), { recursive: true });
  mkdirSync(join(root, 'src/app'), { recursive: true });
  writeFileSync(join(root, 'node_modules/@demo/ui/catalog.json'), JSON.stringify(catalog));
  writeFileSync(join(root, 'src/app/summary.ts'), "@Component({ selector: 'app-summary' }) export class Summary {}\n");
  writeFileSync(join(root, 'screens.json'), JSON.stringify(screens({ name: 'button', inputs: ['label'] }, { name: 'summary', selector: 'app-summary' })));
  const cli = (...args) => spawnSync('node', [script, '--root', root, ...args], { encoding: 'utf8' });
  const ok = cli('--screens', 'screens.json', '--package', '@demo/ui', '--write');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /Already in the project: summary -> app-summary/);
  assert.equal(JSON.parse(readFileSync(join(root, 'ds-gaps.json'), 'utf8')).screens[0].provided.length, 1);
  assert.equal(cli('--screens', 'screens.json').status, 2);
  assert.equal(cli('--package', '@demo/ui').status, 1);
});
