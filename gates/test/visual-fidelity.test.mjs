import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateVisualFidelity, checkVisualFidelity, checkVisualFidelityEvidence } from '../visual-fidelity.mjs';

const axe = { critical: 0, serious: 0, moderate: 1, minor: 2 };
const screen = (fields = {}) => ({ id: 'order', viewport: '1280x800', diffRatio: 0.005, axe, knownDiffs: [], ...fields });
const accepted = [{ id: 'font', screen: 'order', reason: 'font hinting differs', acceptedBy: 'designer', evidence: 'design ticket' }];

test('within limits with clean accessibility is go', () => {
  const r = evaluateVisualFidelity({ screens: [screen()] }, { expectedScreens: ['order'] });
  assert.equal(r.status, 'go');
  assert.equal(r.ok, true);
});

test('missing screen, unmeasured axe, serious axe violation and excess diff are no-go', () => {
  assert.match(evaluateVisualFidelity({ screens: [screen()] }, { expectedScreens: ['order', 'detail'] }).findings.join('\n'), /detail: screen is missing/);
  assert.match(evaluateVisualFidelity({ screens: [screen({ axe: {} })] }).findings.join('\n'), /not measured/);
  assert.match(evaluateVisualFidelity({ screens: [screen({ axe: { ...axe, serious: 1 } })] }).findings.join('\n'), /never acceptable/);
  assert.equal(evaluateVisualFidelity({ screens: [screen({ diffRatio: 0.04 })] }).status, 'no-go');
  assert.equal(evaluateVisualFidelity({ screens: [] }).status, 'no-go');
});

test('partial needs every known diff accepted by a human and stays within the explicit caps', () => {
  const withKnown = (diffRatio, known = 0.03) => ({ screens: [screen({ diffRatio, knownDiffs: [{ id: 'font', diffRatio: known, region: 'header' }] })] });
  const ok = evaluateVisualFidelity(withKnown(0.035), { accepted });
  assert.equal(ok.status, 'partial');
  assert.deepEqual(ok.partial.map((p) => p.acceptedBy), ['designer']);
  assert.match(evaluateVisualFidelity(withKnown(0.035)).findings.join('\n'), /lacks a recorded human acceptance/);
  assert.match(evaluateVisualFidelity(withKnown(0.035), { accepted: [{ ...accepted[0], acceptedBy: '' }] }).findings.join('\n'), /human acceptance/);
  assert.match(evaluateVisualFidelity(withKnown(0.08, 0.07), { accepted }).findings.join('\n'), /accepted-diff limit/);
  assert.match(evaluateVisualFidelity(withKnown(0.05, 0.01), { accepted }).findings.join('\n'), /unexplained diff/);
});

test('limits can be tightened but never loosened past the ceilings', () => {
  const report = { screens: [screen({ diffRatio: 0.03 })] };
  assert.equal(evaluateVisualFidelity(report, { limits: { maxDiffRatio: 0.01 } }).status, 'no-go');
  assert.equal(evaluateVisualFidelity(report, { limits: { maxDiffRatio: 0.5 } }).limits.maxDiffRatio, 0.05);
  assert.equal(evaluateVisualFidelity({ screens: [screen({ diffRatio: 0.06 })] }, { limits: { maxDiffRatio: 0.9 } }).status, 'no-go');
});

test('report file must exist inside the repository and be readable JSON', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'visual-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'visual-report.json'), JSON.stringify({ screens: [screen()] }));
  const record = { visualFidelity: { report: 'visual-report.json', screens: ['order'] } };
  assert.equal(checkVisualFidelity(root, record).status, 'go');
  assert.equal(checkVisualFidelity(root, { visualFidelity: { ...record.visualFidelity, screens: ['order', 'x'] } }).ok, false);
  assert.equal(checkVisualFidelity(root, { visualFidelity: { report: '../outside.json' } }).ok, false);
  assert.equal(checkVisualFidelity(root, { visualFidelity: { report: 'missing.json' } }).ok, false);
  writeFileSync(join(root, 'bad.json'), 'nope');
  assert.match(checkVisualFidelity(root, { visualFidelity: { report: 'bad.json' } }).findings.join(), /not valid JSON/);
});

test('evidence needs status, command evidence, reference, report and screens; partial needs human acceptance and limits', () => {
  const good = { status: 'go', evidence: 'visual-fidelity: PASS', reference: 'US-001 screenshot', report: 'visual-report.json', screens: ['order'] };
  assert.equal(checkVisualFidelityEvidence({ visualFidelity: good }).ok, true);
  for (const fields of [{ status: 'pending' }, { evidence: '' }, { reference: '<ref>' }, { report: '' }, { screens: [] }]) {
    assert.equal(checkVisualFidelityEvidence({ visualFidelity: { ...good, ...fields } }).ok, false, JSON.stringify(fields));
  }
  assert.equal(checkVisualFidelityEvidence({}).ok, false);
  const partial = { ...good, status: 'partial', limits: { maxDiffRatio: 0.02 }, acceptedDiffs: accepted };
  assert.equal(checkVisualFidelityEvidence({ visualFidelity: partial }).ok, true);
  assert.equal(checkVisualFidelityEvidence({ visualFidelity: { ...partial, acceptedDiffs: [] } }).ok, false);
  assert.equal(checkVisualFidelityEvidence({ visualFidelity: { ...partial, acceptedDiffs: [{ ...accepted[0], reason: '' }] } }).ok, false);
  assert.equal(checkVisualFidelityEvidence({ visualFidelity: { ...partial, limits: undefined } }).ok, false);
  assert.equal(checkVisualFidelityEvidence({ visualFidelity: { status: 'not-applicable', evidence: 'log' } }).ok, false);
  assert.equal(checkVisualFidelityEvidence({ visualFidelity: { status: 'not-applicable', evidence: 'log', reason: 'no UI in this US' } }).ok, true);
});
