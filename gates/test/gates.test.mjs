import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkNoHandwrittenDtos } from '../no-handwritten-dtos.mjs';
import { checkI18nParity } from '../i18n-parity.mjs';
import { checkAcCoverage } from '../ac-coverage.mjs';
import { detectMode, backendModePreflight, checkNoCommittedGeneratedJava } from '../contracts-mode.mjs';

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'gate-'));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), c);
  }
  return root;
}

test('flags hand-written DTOs but allows generated client', () => {
  const root = project({
    'src/app/user.ts': 'export interface UserDto { id: string }',
    'src/generated/api.ts': 'export interface PetDto { id: string }',
  });
  const r = checkNoHandwrittenDtos(root);
  assert.equal(r.ok, false);
  assert.equal(r.findings.length, 1);
});

test('ac coverage reports uncovered ACs', () => {
  const root = project({
    'US-1.md': 'AC-1 AC-2',
    'src/FooTest.java': '// US-1/AC-1',
  });
  const r = checkAcCoverage(root, join(root, 'US-1.md'));
  assert.equal(r.ok, false);
  assert.deepEqual(r.findings, ['no test references AC-2']);
});

test('i18n parity flags missing and extra keys', () => {
  const root = project({
    'public/i18n/en.json': '{"a":"x","b":{"c":"y"}}',
    'public/i18n/pt.json': '{"a":"x","d":"z"}',
  });
  const r = checkI18nParity(root);
  assert.equal(r.ok, false);
  assert.deepEqual(r.findings.sort(), ['pt.json: extra d', 'pt.json: missing b.c']);
});

test('contracts mode: explicit > install.json > auto-detect, default repo', () => {
  const be = project({ 'openapi/a.yaml': 'x' });
  assert.equal(detectMode('java', be), 'backend');
  assert.equal(detectMode('java', be, 'repo'), 'repo');
  assert.equal(detectMode('java', project({ 'pom.xml': '' })), 'repo');
  assert.equal(detectMode('java', project({ '.harness/install.json': '{"contractsMode":"backend"}' })), 'backend');
  assert.equal(detectMode('angular', project({ 'package.json': '{"scripts":{"generate:contracts":"x"}}' })), 'backend');
  assert.equal(detectMode('angular', project({ 'package.json': '{"scripts":{}}' })), 'repo');
});

test('backend mode preflight needs the spec and the Maven generator (java) or the generate script (angular)', () => {
  assert.equal(backendModePreflight('java', project({ 'pom.xml': '' })).length, 2);
  const ok = project({ 'openapi/a.yaml': 'x', 'pom.xml': '<artifactId>openapi-generator-maven-plugin</artifactId>' });
  assert.deepEqual(backendModePreflight('java', ok), []);
  assert.equal(backendModePreflight('angular', project({ 'package.json': '{}' })).length, 1);
  assert.deepEqual(backendModePreflight('angular', project({ 'package.json': '{"scripts":{"generate:contracts":"x"}}' })), []);
});

test('generated OpenAPI code committed under src is flagged', () => {
  const gen = '@Generated(value = "org.openapitools.codegen.languages.SpringCodegen")';
  const bad = project({ 'src/main/java/a/Dto.java': `${gen}\nclass Dto {}` });
  assert.equal(checkNoCommittedGeneratedJava(bad).ok, false);
  assert.equal(checkNoCommittedGeneratedJava(project({ 'src/main/java/a/Ok.java': 'class Ok {}' })).ok, true);
});
