import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSensitiveData, checkSensitiveIntegrationsEvidence } from '../sensitive-data.mjs';

const harness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
function write(root, file, content) {
  mkdirSync(join(root, file, '..'), { recursive: true });
  writeFileSync(join(root, file), content);
}
function project(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sensitive-data-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', root]);
  write(root, '.gitignore', 'private/\napplication-private.yaml\n');
  for (const [file, text] of Object.entries(files)) write(root, file, text);
  return root;
}
const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });

test('allows generic ports/mock docs, placeholders and local/public documentation URLs', (t) => {
  const root = project(t, {
    'docs/integrations.md': '| Lookup | Opaque id | Entry or absent | Mock |',
    'src/main/resources/application.yaml': 'collector: http://localhost:4318\nclient-secret: ${PRIVATE_SECRET}\n',
    'README.md': 'https://docs.spring.io https://example.invalid/mock',
    'private/config.yaml': ['service', 'internal'].join('.'),
    'private/application-private.yaml': ['password', 'private-value'].join(': '),
  });
  git(root, 'add', '.');
  assert.equal(checkSensitiveData(root).ok, true);
});

test('checks new, tracked working and staged text without disclosing matched values', (t) => {
  const address = 'https://' + ['service', 'internal'].join('.') + '/resource';
  const root = project(t, { 'adapter.txt': address });
  let result = checkSensitiveData(root);
  assert.equal(result.ok, false);
  assert.match(result.findings.join('\n'), /internal host/);
  assert.ok(!JSON.stringify(result).includes(address));
  git(root, 'add', '.');
  write(root, 'adapter.txt', 'generic mock');
  result = checkSensitiveData(root);
  assert.equal(result.ok, false);
  assert.match(result.findings.join('\n'), /\(index\)/);
  git(root, 'add', '.');
  write(root, 'adapter.txt', address);
  assert.match(checkSensitiveData(root).findings.join('\n'), /\(worktree\)/);
});

test('rejects private network, auth-path, token, credential and private-key patterns', (t) => {
  const cases = [
    'http://' + [10, 20, 30, 40].join('.') + '/resource',
    'http://' + [172, 20, 1, 2].join('.'),
    'http://' + [192, 168, 1, 2].join('.'),
    'http://' + [169, 254, 1, 2].join('.'),
    'https://[' + ['fd00', '', '1'].join(':') + ']/resource',
    'https://' + 'internal-service' + '/resource',
    '/' + ['oauth', 'token'].join('/'),
    '/' + ['oauth2', 'authorize'].join('/'),
    ['gh', 'p_', 'a'.repeat(30)].join(''),
    ['-----BEGIN ', 'PRIVATE KEY-----'].join(''),
    ['client', 'secret'].join('_') + ': ' + 'unapproved-literal',
    ['PASSWORD', 'unapproved-literal'].join('='),
    ['password: ${', 'PRIVATE_SECRET', ':unapproved-literal}'].join(''),
    ['const ', 'token', ' = \"', 'unapproved-literal', '\";'].join(''),
    ['https://', 'user', ':', 'unapproved-literal', '@example.invalid'].join(''),
    'https://example.invalid/resource?' + ['access', 'token'].join('_') + '=' + 'unapproved-literal',
    ['Bearer ', 'a'.repeat(30)].join(''),
  ];
  for (const content of cases) {
    const result = checkSensitiveData(project(t, { 'source.txt': content }));
    assert.equal(result.ok, false);
    assert.ok(!result.findings.some((f) => f.includes(content)), 'finding must redact the source value');
  }
});

test('ignored case-insensitive local denylist catches names/contracts and redacts sensitive filenames', (t) => {
  const term = ['SYNTHETIC', 'SERVICE'].join('-');
  const root = project(t, {
    'private/denylist.txt': '# local-only terms\n' + term + '\n',
    'docs/model.md': term.toLowerCase() + ' upstream schema',
    [`docs/${term}.txt`]: 'generic text',
  });
  const result = checkSensitiveData(root);
  assert.equal(result.ok, false);
  assert.match(result.findings.join('\n'), /local denylist match/);
  assert.match(result.findings.join('\n'), /sensitive filename/);
  assert.ok(!JSON.stringify(result).toLowerCase().includes(term.toLowerCase()));
});

test('fails unignored/force-added private files, missing Git discovery and symlinks', (t) => {
  const noGit = mkdtempSync(join(tmpdir(), 'no-git-sensitive-'));
  t.after(() => rmSync(noGit, { recursive: true, force: true }));
  assert.equal(checkSensitiveData(noGit).ok, false);
  const root = project(t, { 'private/config.txt': 'synthetic local configuration' });
  git(root, 'add', '-f', 'private/config.txt');
  assert.equal(checkSensitiveData(root).ok, false);
  assert.ok(!checkSensitiveData(root).findings.join('\n').includes('config.txt'));
  const missingIgnores = project(t);
  write(missingIgnores, '.gitignore', '');
  assert.match(checkSensitiveData(missingIgnores).findings.join('\n'), /Git ignores must protect/);
  const links = project(t, { 'private/data.txt': 'synthetic' });
  symlinkSync(join(links, 'private/data.txt'), join(links, 'source.txt'));
  assert.match(checkSensitiveData(links).findings.join('\n'), /symlink not scanned/);
});

test('binary content is explicitly not checked and subdirectory scope cannot scan sibling repos', (t) => {
  const root = project(t, { 'safe/icon.bin': Buffer.from([0, 1, 2]), 'other/blocked.txt': '/' + ['oauth', 'token'].join('/') });
  git(root, 'add', '.');
  const result = checkSensitiveData(join(root, 'safe'));
  assert.equal(result.ok, true);
  assert.ok(result.notChecked.length > 0);
  assert.ok(!JSON.stringify(result).includes('other'));
});

test('sensitive-integrations evidence fails closed and template starts pending', () => {
  const good = { status: 'go', evidence: 'node sensitive-data.mjs: PASS log; generic ports/mocks and ignored private files inspected' };
  assert.equal(checkSensitiveIntegrationsEvidence({ sensitiveIntegrations: good }).ok, true);
  for (const entry of [undefined, {}, ...['pending', 'no-go', 'not-applicable'].map((status) => ({ ...good, status })),
    { ...good, evidence: '' }, { ...good, evidence: '<placeholder>' }]) {
    assert.equal(checkSensitiveIntegrationsEvidence({ sensitiveIntegrations: entry }).ok, false);
  }
  assert.equal(JSON.parse(readFileSync(join(harness, 'core/templates/run-record.json'))).sensitiveIntegrations.status, 'pending');
});

test('CLI fails actual sensitive input and passes generic project files', (t) => {
  const root = project(t, { 'docs/integrations.md': 'generic capability' });
  const run = () => spawnSync(process.execPath, [join(harness, 'gates/sensitive-data.mjs')], { cwd: root, encoding: 'utf8' });
  assert.equal(run().status, 0);
  write(root, 'adapter.txt', '/' + ['oauth', 'token'].join('/'));
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /integration authentication path/);
});
