import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../lib/driver.mjs';

const us = (o = {}) => `# US-1
- Module: \`orders\`
- Contract impact: ${o.impact ?? 'new'}
- Contract version: ${o.version ?? '0.0.0'}
- AC-01: Order is created
`;

test('missing US blocks', () => {
  assert.equal(decide({ usText: '' }).step, 'blocked');
});

test('template US is no-go with blockers', () => {
  const r = decide({ usText: '- Module: `<module>`\n- Contract impact: new | changed | none\n' });
  assert.equal(r.step, 'readiness');
  assert.equal(r.blockers.length, 3);
});

test('contract change without published version goes to analyst', () => {
  assert.equal(decide({ usText: us() }).role, 'analyst');
});

test('published contract starts implementation', () => {
  assert.equal(decide({ usText: us({ version: '1.2.0' }) }).step, 'implement');
});

test('no contract impact skips the model step', () => {
  assert.equal(decide({ usText: us({ impact: 'none' }) }).step, 'implement');
});

test('walks gates -> review -> approval -> delivery', () => {
  const t = us({ version: '1.0.0' });
  const rec = (g, reviewer = null) => ({
    gates: g, reviewer,
    codingGuidelines: { assumptions: [], successCriteria: ['order is created'], scopeReview: 'only order behavior changed', unverified: [],
      review: { status: 'go', evidence: 'reviewer checked scope and execution log' } },
    checks: [{ command: 'npm test', status: 'go', evidence: 'test run log: order created passes' }],
    acCoverage: { 'AC-01': { tests: ['create order test'], status: 'go' } },
  });
  assert.equal(decide({ usText: t, runRecord: rec({}) }).step, 'gates');
  assert.equal(decide({ usText: t, runRecord: rec({ readyForReview: 'go' }) }).step, 'review');
  assert.equal(decide({ usText: t, runRecord: rec({ readyForReview: 'go' }, 'x') }).step, 'approval');
  assert.equal(decide({ usText: t, runRecord: rec({ readyForReview: 'go', dod: 'go' }, 'x') }).step, 'delivery');
});

test('story marked Readiness: blocked is no-go', () => {
  const r = decide({ usText: `${us({ version: '1.2.0' })}- Readiness: blocked\n` });
  assert.equal(r.step, 'readiness');
});

test('ready-for-review flag cannot bypass mandatory evidence or missing AC coverage', () => {
  const r = decide({ usText: us({ version: '1.0.0' }), runRecord: { gates: { readyForReview: 'go' } } });
  assert.equal(r.step, 'gates');
  assert.match(r.blockers.join('\n'), /missing AC coverage/);
});

test('mandatory Socket, reviewer conformity and authorized commit evidence cannot be bypassed', () => {
  const record = {
    repo: 'frontend', gates: { readyForReview: 'go', dod: 'go' }, reviewer: 'distinct-reviewer',
    codingGuidelines: { assumptions: [], successCriteria: ['order is created'], scopeReview: 'order only', unverified: [],
      review: { status: 'pending', evidence: '' } },
    checks: [{ command: 'npm test', status: 'go', evidence: 'test log' }],
    acCoverage: { 'AC-01': { tests: ['order test'], status: 'go' } },
  };
  const next = () => decide({ usText: us({ version: '1.0.0' }), runRecord: record });
  assert.equal(next().step, 'gates');
  record.socketPattern = { status: 'go', evidence: 'socket-pattern: 1 screen passes' };
  assert.equal(next().step, 'review');
  record.codingGuidelines.review = { status: 'go', evidence: 'review checked conformity' };
  record.conventionalCommit = { authorized: true, status: 'pending', evidence: '' };
  assert.equal(next().step, 'gates');
  record.conventionalCommit = { authorized: true, status: 'go', evidence: 'message format passes; approved by human' };
  assert.equal(next().step, 'delivery');
});
