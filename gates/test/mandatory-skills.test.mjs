import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCodingGuidelines } from '../coding-guidelines.mjs';
import { checkConventionalCommit } from '../conventional-commit.mjs';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const record = () => ({
  codingGuidelines: { assumptions: [], successCriteria: ['unknown id returns 404'], scopeReview: 'only endpoint and tests changed; no orphan imports',
    unverified: ['browser flow not exercised'] },
  checks: [{ command: './mvnw verify', status: 'go', evidence: 'run log: 2 tests passed' }],
  acCoverage: { 'AC-01': { status: 'go', tests: ['ExampleTest#unknownId'] } },
});

test('coding evidence accepts recorded checks and explicitly unverified work without claiming it passed', () => {
  assert.equal(checkCodingGuidelines(record()).ok, true);
});

test('coding evidence rejects missing evidence, failures and uncovered ACs', () => {
  assert.equal(checkCodingGuidelines({}).ok, false);
  const r = record();
  r.checks[0].status = 'no-go';
  r.acCoverage['AC-02'] = { status: 'pending', tests: [] };
  assert.match(checkCodingGuidelines(r).findings.join('\n'), /failing checks/);
  assert.match(checkCodingGuidelines(r).findings.join('\n'), /every AC/);
  r.checks[0].status = 'go';
  r.checks[0].evidence = '';
  assert.match(checkCodingGuidelines(r).findings.join('\n'), /execution evidence/);
});

test('conventional message accepts scopes, breaking markers, body/footers and custom types', () => {
  for (const m of ['feat(ui): add screen', 'fix!: reject invalid id', 'custom: describe change',
    'feat(api): change request\r\n\r\nBREAKING CHANGE: id is required\r\n\r\nCo-authored-by: A <a@example.com>']) {
    assert.equal(checkConventionalCommit(m).ok, true, m);
  }
});

test('conventional message rejects malformed subject, empty description, period and unseparated body', () => {
  for (const m of ['add screen', 'feat: ', 'fix(): bug', 'fix: correct bug.', 'fix: correct bug\nbody']) {
    assert.equal(checkConventionalCommit(m).ok, false, m);
  }
});

test('evidence and message CLI gates accept valid files and fail invalid ones without git/network', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'mandatory-cli-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const gates = dirname(dirname(fileURLToPath(import.meta.url)));
  for (const [gate, value, invalid] of [
    ['coding-guidelines.mjs', JSON.stringify(record()), '{}'],
    ['conventional-commit.mjs', 'feat: add screen', 'unformatted subject'],
  ]) {
    const file = join(root, 'input');
    writeFileSync(file, value);
    assert.equal(spawnSync(process.execPath, [join(gates, gate), file]).status, 0);
    writeFileSync(file, invalid);
    assert.equal(spawnSync(process.execPath, [join(gates, gate), file]).status, 1);
  }
});

test('security evidence checks fields, counts and the mechanical verdict rule', async () => {
  const { checkSecurityReview, securityVerdict } = await import('../security-review.mjs');
  const finding = (o = {}) => ({ id: 'SEC-001', criticality: 'High', confidence: 'Likely', location: 'A.java:10', introducedByChange: 'Yes', fix: 'add ownership check', ...o });
  const sec = (findings, verdict, o = {}) => ({ securityReview: { mode: 'diff', scope: 'main...HEAD, 2 files', stack: 'Java', report: 'report.md', verdict,
    counts: { critical: 0, high: findings.filter((f) => f.criticality === 'High').length, medium: 0, low: findings.filter((f) => f.criticality === 'Low').length, info: 0 },
    findings, checkedWithNoFindings: [], notChecked: ['runtime config'], ...o } });
  assert.equal(checkSecurityReview(sec([], 'APPROVE')).ok, true);
  assert.equal(checkSecurityReview(sec([finding({ criticality: 'Low' })], 'APPROVE WITH NOTES')).ok, true);
  assert.equal(checkSecurityReview({}).ok, false);
  assert.match(checkSecurityReview(sec([finding()], 'BLOCK MERGE')).findings.join('\n'), /blocks review/);
  assert.match(checkSecurityReview(sec([finding()], 'APPROVE')).findings.join('\n'), /verdict rule/);
  assert.match(checkSecurityReview(sec([finding()], 'BLOCK MERGE', { counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 } })).findings.join('\n'), /counts/);
  assert.equal(securityVerdict([finding({ confidence: 'Needs verification' })], 'diff'), 'FIX BEFORE MERGE');
  assert.equal(securityVerdict([finding({ introducedByChange: 'No, already existed' })], 'diff'), 'APPROVE');
  assert.equal(securityVerdict([finding({ introducedByChange: 'No, already existed' })], 'full'), 'BLOCK MERGE');
});

test('security evidence reports malformed finding entries instead of throwing', async () => {
  const { checkSecurityReview } = await import('../security-review.mjs');
  for (const bad of [null, 'x', 7]) {
    const r = checkSecurityReview({ securityReview: { mode: 'diff', scope: 's', stack: 'Java', report: 'r', verdict: 'APPROVE',
      counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, findings: [bad], checkedWithNoFindings: [], notChecked: [] } });
    assert.equal(r.ok, false);
    assert.match(r.findings.join('\n'), /must be an object/);
  }
});
