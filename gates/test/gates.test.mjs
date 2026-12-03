import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkNoHandwrittenDtos } from '../no-handwritten-dtos.mjs';
import { checkI18nParity } from '../i18n-parity.mjs';
import { checkAcCoverage } from '../ac-coverage.mjs';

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
