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
  const rec = (g, reviewer = null) => ({ gates: g, reviewer });
  assert.equal(decide({ usText: t, runRecord: rec({}) }).step, 'gates');
  assert.equal(decide({ usText: t, runRecord: rec({ readyForReview: 'go' }) }).step, 'review');
  assert.equal(decide({ usText: t, runRecord: rec({ readyForReview: 'go' }, 'x') }).step, 'approval');
  assert.equal(decide({ usText: t, runRecord: rec({ readyForReview: 'go', dod: 'go' }, 'x') }).step, 'delivery');
});

test('story marked Readiness: blocked is no-go', () => {
  const r = decide({ usText: `${us({ version: '1.2.0' })}- Readiness: blocked\n` });
  assert.equal(r.step, 'readiness');
});
