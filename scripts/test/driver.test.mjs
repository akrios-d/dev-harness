import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide as decideStory } from '../lib/driver.mjs';
const decide = (input) => decideStory({ contractVersion: input.runRecord?.contractVersion ?? input.story?.contractVersion, ...input });
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const us = (o = {}) => ({
  status: 'active', id: 'orders-flow', path: 'openspec/changes/orders-flow', sha256: 'a'.repeat(64), text: '', module: 'orders',
  impact: o.impact ?? 'new', readiness: o.blocked ? 'blocked' : 'approved', blockers: o.blocked ? ['requirement not approved TO BE'] : [],
  baselineBlockers: o.baseline ?? [], acs: [{ id: 'AC-01', text: 'Order is created' }],
  contractVersion: o.version ?? '0.0.0',
});
const testing = () => ({ status: 'go', command: 'npm test', result: '12 passed, 0 failed',
  coverage: { happy: 'AC-01 test', validation: 'N/A: no input', error: 'AC-02 test' } });
const visual = () => ({ status: 'go', evidence: 'visual-fidelity: PASS, log', reference: 'US-001 approved screenshot', report: 'visual-report.json',
  screens: ['order'], review: { status: 'go', evidence: 'reviewer re-read report, limits and screenshots' } });
const observability = () => ({ status: 'go', evidence: 'observability gate PASS log', signals: 'runtime trace/metrics log',
  privacy: 'allowlisted payload inspection log', review: { status: 'go', evidence: 'independent runtime/privacy verification' } });
const sensitiveIntegrations = () => ({ status: 'go', evidence: 'sensitive-data PASS; generic ports/mocks/private ignores verified',
  review: { status: 'go', evidence: 'independent source/artifact/history verification' } });

test('missing US blocks', () => {
  assert.equal(decide({ story: null }).step, 'blocked');
});

test('template US is no-go with blockers', () => {
  const r = decide({ story: { ...us(), module: '', impact: 'x', acs: [] } });
  assert.equal(r.step, 'readiness');
  assert.equal(r.blockers.length, 3);
});

test('contract change without published version goes to analyst', () => {
  assert.equal(decide({ story: us() }).role, 'analyst');
});

test('published contract starts implementation', () => {
  assert.equal(decide({ story: us({ version: '1.2.0' }) }).step, 'implement');
});

test('no contract impact skips the model step', () => {
  assert.equal(decide({ story: us({ impact: 'none' }) }).step, 'implement');
});

test('walks gates -> review -> approval -> delivery', () => {
  const t = us({ version: '1.0.0' });
  const rec = (g, reviewer = null) => ({
    gates: g, reviewer, repo: 'contracts', sensitiveIntegrations: sensitiveIntegrations(),
    codingGuidelines: { assumptions: [], successCriteria: ['order is created'], scopeReview: 'only order behavior changed', unverified: [],
      review: { status: 'go', evidence: 'reviewer checked scope and execution log' } },
    checks: [{ command: 'npm test', status: 'go', evidence: 'test run log: order created passes' }],
    acCoverage: { 'AC-01': { tests: ['create order test'], status: 'go' } },
  });
  assert.equal(decide({ story: t, runRecord: rec({}) }).step, 'gates');
  assert.equal(decide({ story: t, runRecord: rec({ readyForReview: 'go' }) }).step, 'review');
  assert.equal(decide({ story: t, runRecord: rec({ readyForReview: 'go' }, 'x') }).step, 'approval');
  const ready = rec({ readyForReview: 'go', dod: 'go' }, 'x');
  assert.equal(decide({ story: t, runRecord: ready }).step, 'approval');
  ready.humanApprovals = { dod: { status: 'go', approvedBy: 'human', evidence: 'approved', evidenceRef: 'dod-proof' } };
  assert.equal(decide({ story: t, runRecord: ready }).step, 'delivery');
});

test('story marked Readiness: blocked is no-go', () => {
  const r = decide({ story: us({ version: '1.2.0', blocked: true }) });
  assert.equal(r.step, 'readiness');
});

test('ready-for-review flag cannot bypass mandatory evidence or missing AC coverage', () => {
  const r = decide({ story: us({ version: '1.0.0' }), runRecord: { repo: 'frontend', gates: { readyForReview: 'go' } } });
  assert.equal(r.step, 'gates');
  assert.match(r.blockers.join('\n'), /missing AC coverage/);
});

test('mandatory Socket, reviewer conformity and authorized commit evidence cannot be bypassed', () => {
  const record = {
    repo: 'frontend', gates: { readyForReview: 'go', dod: 'go' }, reviewer: 'distinct-reviewer', testing: testing(), observability: observability(), sensitiveIntegrations: sensitiveIntegrations(),
    visualFidelity: visual(),
    frontendBusinessRules: { status: 'go', evidence: 'lexical gate log', contract: 'approved spec v1.0.0',
      review: { status: 'go', evidence: 'backend ownership traced to approved spec' } },
    codingGuidelines: { assumptions: [], successCriteria: ['order is created'], scopeReview: 'order only', unverified: [],
      review: { status: 'pending', evidence: '' } },
    checks: [{ command: 'npm test', status: 'go', evidence: 'test log' }],
    acCoverage: { 'AC-01': { tests: ['order test'], status: 'go' } },
  };
  const next = () => decide({ story: us({ version: '1.0.0' }), runRecord: record });
  assert.equal(next().step, 'gates');
  record.socketPattern = { status: 'go', evidence: 'socket-pattern: 1 screen passes' };
  assert.equal(next().step, 'review');
  record.codingGuidelines.review = { status: 'go', evidence: 'review checked conformity' };
  record.conventionalCommit = { authorized: true, status: 'pending', evidence: '' };
  assert.equal(next().step, 'gates');
  record.conventionalCommit = { authorized: true, status: 'go', evidence: 'message format passes; approved by human' };
  assert.equal(next().step, 'approval');
  record.humanApprovals = { dod: { status: 'go', approvedBy: 'human', evidence: 'approved', evidenceRef: 'dod-proof' } };
  assert.equal(next().step, 'delivery');
});

test('backend-owned version does not imply model approval; separate repo behavior stays compatible', () => {
  const input = { story: us({ version: '1.2.0' }), contractsMode: 'backend' };
  assert.equal(decide(input).step, 'model');
  assert.equal(decide({ ...input, runRecord: { modelApproval: { status: 'go' } } }).step, 'model');
  const approved = { modelApproval: { status: 'go', approvedBy: 'human reviewer', evidence: 'approved model PR', evidenceRef: 'model-proof' } };
  assert.equal(decide({ ...input, runRecord: approved }).step, 'gates');
  assert.equal(decide({ story: input.story }).step, 'implement');
  assert.equal(decide({ story: us({ impact: 'none' }), contractsMode: 'backend' }).step, 'implement');
});

test('next CLI loads an OpenSpec change; AS IS baseline gate comes first', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'driver-mode-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const os = join(root, 'backend/openspec');
  mkdirSync(join(root, 'backend/openapi'), { recursive: true });
  mkdirSync(join(os, 'specs/orders'), { recursive: true });
  mkdirSync(join(os, 'changes/orders-flow/specs/orders'), { recursive: true });
  writeFileSync(join(os, 'specs/orders/spec.md'), '# orders\n\n## Requirements\n\n### Requirement: Create order\nThe system SHALL create orders.\n\n#### Scenario: Created\n- **WHEN** an order is submitted\n- **THEN** it is stored\n');
  writeFileSync(join(os, 'changes/orders-flow/specs/orders/spec.md'), '## ADDED Requirements\n\n### Requirement: Cancel order\nThe system SHALL cancel orders.\n\n#### Scenario: Cancelled\n- **WHEN** cancel is requested\n- **THEN** it is cancelled\n');
  const cli = resolve(dirname(fileURLToPath(import.meta.url)), '../next.mjs');
  const next = (args = []) => JSON.parse(execFileSync(process.execPath,
    [cli, 'orders-flow', '--openspec', os, '--contracts', join(root, 'backend/docs'), ...args], { cwd: root, encoding: 'utf8' }));
  assert.equal(next().step, 'baseline');
  assert.equal(next(['--contracts-mode', 'repo']).step, 'baseline');
  assert.equal(spawnSync(process.execPath, [cli, 'US-1', '--openspec', os], { encoding: 'utf8' }).status, 2);
});

test('pending AS IS baseline blocks before any TO BE step, even when the change is approved', () => {
  const r = decide({ story: us({ version: '1.2.0', baseline: ['AS IS baseline orders/x not approved'] }) });
  assert.equal(r.step, 'baseline');
  assert.equal(r.role, 'human');
});

test('backend runs cannot reach review or delivery without passing, reviewer-verified security evidence', () => {
  const sec = (o = {}) => ({ mode: 'diff', scope: 'main...HEAD, 3 files', stack: 'Java 21, Spring Boot', report: '.harness/security/US-1.md', verdict: 'APPROVE',
    counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, findings: [], checkedWithNoFindings: ['Injection'], notChecked: [], ...o });
  const rec = (securityReview) => ({
    repo: 'backend', gates: { readyForReview: 'go', dod: 'go' }, reviewer: 'x', securityReview, testing: testing(), observability: observability(), sensitiveIntegrations: sensitiveIntegrations(),
    springConfigYaml: { status: 'go', evidence: 'spring-config-yaml: PASS' },
    codingGuidelines: { assumptions: [], successCriteria: ['order is created'], scopeReview: 'order only', unverified: [],
      review: { status: 'go', evidence: 'reviewed' } },
    socketPattern: { status: 'go', evidence: 'gate log' },
    checks: [{ command: './mvnw verify', status: 'go', evidence: 'log' }],
    acCoverage: { 'AC-01': { tests: ['t'], status: 'go' } },
  });
  const t = us({ version: '1.0.0' });
  assert.match(decide({ story: t, runRecord: rec(undefined) }).reason, /security-review/);
  const blocked = sec({ verdict: 'BLOCK MERGE', counts: { critical: 1, high: 0, medium: 0, low: 0, info: 0 },
    findings: [{ id: 'SEC-001', criticality: 'Critical', confidence: 'Confirmed', location: 'A.java:10', introducedByChange: 'Yes', fix: 'parameterize query' }] });
  assert.equal(decide({ story: t, runRecord: rec(blocked) }).step, 'gates');
  assert.equal(decide({ story: t, runRecord: rec(sec()) }).step, 'review');
  const verified = sec({ review: { status: 'go', evidence: 'reviewer re-read report against diff' } });
  const delivery = rec(verified);
  assert.equal(decide({ story: t, runRecord: delivery }).step, 'approval');
  delivery.humanApprovals = { dod: { status: 'go', approvedBy: 'human', evidence: 'approved', evidenceRef: 'dod-proof' } };
  assert.equal(decide({ story: t, runRecord: delivery }).step, 'delivery');
});

test('frontend runs in both layouts require passing business-rule evidence before review and ownership verification before delivery', () => {
  for (const contractsMode of ['repo', 'backend']) {
    const record = {
      repo: 'frontend', gates: { readyForReview: 'go', dod: 'go' }, testing: testing(), observability: observability(), sensitiveIntegrations: sensitiveIntegrations(),
      modelApproval: { status: 'go', approvedBy: 'human', evidence: 'approved spec PR', evidenceRef: 'model-proof' },
      visualFidelity: visual(),
      codingGuidelines: { assumptions: [], successCriteria: ['display total'], scopeReview: 'UI only', unverified: [],
        review: { status: 'go', evidence: 'reviewed scope and execution' } },
      socketPattern: { status: 'go', evidence: 'gate log' },
      checks: [{ command: 'npm test', status: 'go', evidence: 'log' }],
      acCoverage: { 'AC-01': { tests: ['order test'], status: 'go' } },
    };
    const next = () => decide({ story: us({ version: '1.0.0' }), contractsMode, runRecord: record });
    assert.match(next().reason, /frontend-business-rules/);
    const good = { status: 'go', evidence: 'frontend-business-rules: PASS, log', contract: 'approved example.yaml v1.0.0' };
    for (const fields of [{ status: 'pending' }, { status: 'no-go' }, { status: 'not-applicable' }, { evidence: '' }, { contract: '' }]) {
      record.frontendBusinessRules = { ...good, ...fields };
      assert.equal(next().step, 'gates');
    }
    record.frontendBusinessRules = { ...good };
    assert.equal(next().step, 'review');
    record.reviewer = 'distinct-context';
    for (const review of [undefined, { status: 'pending', evidence: '' }, { status: 'no-go', evidence: 'business rules remain' }, { status: 'go', evidence: '' }]) {
      record.frontendBusinessRules.review = review;
      assert.match(next().reason, /independent reviewer evidence/);
    }
    record.frontendBusinessRules.review = { status: 'go', evidence: 'reviewer traced code to backend and approved contract, including heuristic blind spots' };
    record.gates.dod = 'pending';
    assert.equal(next().step, 'approval');
    record.gates.dod = 'go';
    record.humanApprovals = { dod: { status: 'go', approvedBy: 'human', evidence: 'approved', evidenceRef: 'dod-proof' } };
    assert.equal(next().step, 'delivery');
    record.frontendBusinessRules.status = 'no-go';
    assert.equal(next().step, 'gates');
  }
});

test('backend review/delivery require passing YAML configuration evidence in either layout', () => {
  for (const contractsMode of ['repo', 'backend']) {
    const record = {
      repo: 'backend', reviewer: 'distinct-context', gates: { readyForReview: 'go', dod: 'go' }, testing: testing(), observability: observability(), sensitiveIntegrations: sensitiveIntegrations(),
      modelApproval: { status: 'go', approvedBy: 'human', evidence: 'approved spec', evidenceRef: 'model-proof' },
      codingGuidelines: { assumptions: [], successCriteria: ['YAML configuration'], scopeReview: 'configuration only', unverified: [],
        review: { status: 'go', evidence: 'reviewed' } },
      socketPattern: { status: 'go', evidence: 'gate log' },
      checks: [{ command: './mvnw verify', status: 'go', evidence: 'log' }],
      acCoverage: { 'AC-01': { tests: ['configuration test'], status: 'go' } },
      securityReview: { mode: 'diff', scope: 'configuration change', stack: 'Java', report: 'report ref', verdict: 'APPROVE',
        counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, findings: [], checkedWithNoFindings: [], notChecked: [],
        review: { status: 'go', evidence: 'report reviewed' } },
    };
    const next = () => decide({ story: us({ version: '1.0.0' }), contractsMode, runRecord: record });
    assert.match(next().reason, /spring-config-yaml/);
    for (const entry of [{ status: 'pending', evidence: 'log' }, { status: 'no-go', evidence: 'properties found' },
      { status: 'not-applicable', evidence: 'no config' }, { status: 'go', evidence: '' }]) {
      record.springConfigYaml = entry;
      assert.equal(next().step, 'gates');
    }
    record.springConfigYaml = { status: 'go', evidence: 'spring-config-yaml: PASS, log' };
    record.reviewer = null;
    assert.equal(next().step, 'review');
    record.reviewer = 'distinct-context';
    record.gates.dod = 'pending';
    assert.equal(next().step, 'approval');
    record.gates.dod = 'go';
    record.humanApprovals = { dod: { status: 'go', approvedBy: 'human', evidence: 'approved', evidenceRef: 'dod-proof' } };
    assert.equal(next().step, 'delivery');
    record.springConfigYaml.status = 'no-go';
    assert.equal(next().step, 'gates');
  }
});

test('observability blocks review/delivery in both stacks/layouts until runtime/privacy evidence and review exist', () => {
  for (const contractsMode of ['repo', 'backend']) {
    for (const repo of ['backend', 'frontend']) {
      const record = {
        repo, reviewer: 'distinct-context', gates: { readyForReview: 'go', dod: 'go' }, testing: testing(), sensitiveIntegrations: sensitiveIntegrations(),
        modelApproval: { status: 'go', approvedBy: 'human', evidence: 'approved spec', evidenceRef: 'model-proof' },
        codingGuidelines: { assumptions: [], successCriteria: ['observable behavior'], scopeReview: 'observability only',
          unverified: [], review: { status: 'go', evidence: 'reviewed' } },
        checks: [{ command: 'observability gate', status: 'go', evidence: 'log' }],
        acCoverage: { 'AC-01': { tests: ['observability test'], status: 'go' } },
        socketPattern: { status: 'go', evidence: 'log' },
        springConfigYaml: { status: 'go', evidence: 'log' },
        visualFidelity: visual(),
        frontendBusinessRules: { status: 'go', evidence: 'log', contract: 'approved spec',
          review: { status: 'go', evidence: 'ownership verified' } },
        securityReview: { mode: 'diff', scope: 'observability change', stack: 'Java', report: 'report ref',
          verdict: 'APPROVE', counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
          findings: [], checkedWithNoFindings: [], notChecked: [], review: { status: 'go', evidence: 'reviewed' } },
      };
      const next = () => decide({ story: us({ version: '1.0.0' }), contractsMode, runRecord: record });
      assert.match(next().reason, /Mandatory observability/);
      for (const fields of [{ status: 'pending' }, { status: 'no-go' }, { status: 'not-applicable' },
        { evidence: '' }, { signals: '' }, { privacy: '<placeholder>' }]) {
        record.observability = { ...observability(), ...fields };
        assert.equal(next().step, 'gates');
      }
      record.observability = observability();
      record.reviewer = null;
      assert.equal(next().step, 'review');
      record.reviewer = 'distinct-context';
      for (const review of [undefined, { status: 'pending', evidence: '' }, { status: 'go', evidence: '' }]) {
        record.observability.review = review;
        assert.match(next().reason, /independent runtime and privacy/);
      }
      record.observability = observability();
      record.gates.dod = 'pending';
      assert.equal(next().step, 'approval');
      record.gates.dod = 'go';
      record.humanApprovals = { dod: { status: 'go', approvedBy: 'human', evidence: 'approved', evidenceRef: 'dod-proof' } };
      assert.equal(next().step, 'delivery');
      record.observability.status = 'no-go';
      assert.equal(next().step, 'gates');
    }
  }
});

test('sensitive integration evidence and independent review cannot be bypassed by green flags in either layout', () => {
  for (const repo of [undefined, 'backend|frontend|contracts', 'other']) {
    const result = decide({ story: us({ version: '1.0.0' }), runRecord: { repo, gates: { readyForReview: 'go', dod: 'go' } } });
    assert.equal(result.step, 'gates');
    assert.match(result.reason, /absent\/unknown repo cannot bypass/);
  }
  for (const contractsMode of ['repo', 'backend']) {
    for (const repo of ['backend', 'frontend', 'contracts']) {
      const record = {
        repo, gates: { readyForReview: 'go', dod: 'go' }, reviewer: 'distinct-context',
        modelApproval: { status: 'go', approvedBy: 'human', evidence: 'approved generic spec', evidenceRef: 'model-proof' },
        codingGuidelines: { assumptions: [], successCriteria: ['generic integrations'], scopeReview: 'privacy only',
          unverified: [], review: { status: 'go', evidence: 'reviewed' } },
        checks: [{ command: 'sensitive-data', status: 'go', evidence: 'redacted log' }],
        acCoverage: { 'AC-01': { tests: ['privacy test'], status: 'go' } },
        socketPattern: { status: 'go', evidence: 'log' }, testing: testing(), observability: observability(),
        springConfigYaml: { status: 'go', evidence: 'log' },
        visualFidelity: visual(),
        frontendBusinessRules: { status: 'go', evidence: 'log', contract: 'approved generic spec',
          review: { status: 'go', evidence: 'ownership verified' } },
        securityReview: { mode: 'diff', scope: 'generic mocks change', stack: 'Java', report: 'redacted report',
          verdict: 'APPROVE', counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
          findings: [], checkedWithNoFindings: [], notChecked: [], review: { status: 'go', evidence: 'reviewed' } },
      };
      const next = () => decide({ story: us({ version: '1.0.0' }), contractsMode, runRecord: record });
      assert.match(next().reason, /Mandatory sensitive-integrations/);
      for (const entry of [{ status: 'pending', evidence: 'log' }, { status: 'no-go', evidence: 'redacted finding' },
        { status: 'not-applicable', evidence: 'no integrations' }, { status: 'go', evidence: '' }]) {
        record.sensitiveIntegrations = entry;
        assert.equal(next().step, 'gates');
      }
      record.sensitiveIntegrations = { ...sensitiveIntegrations(), review: undefined };
      record.reviewer = null;
      assert.equal(next().step, 'review');
      record.reviewer = 'distinct-context';
      assert.match(next().reason, /Sensitive integration handling needs independent/);
      record.sensitiveIntegrations.review = { status: 'go', evidence: '<placeholder>' };
      assert.equal(next().step, 'review');
      record.sensitiveIntegrations = sensitiveIntegrations();
      record.humanApprovals = { dod: { status: 'go', approvedBy: 'human', evidence: 'approved', evidenceRef: 'dod-proof' } };
      assert.equal(next().step, 'delivery');
      record.sensitiveIntegrations.status = 'no-go';
      assert.equal(next().step, 'gates');
    }
  }
});

test('testing evidence (command, result, happy/validation/error coverage) blocks review until complete', () => {
  const record = { repo: 'frontend', reviewer: 'x', gates: { readyForReview: 'go', dod: 'go' }, testing: testing(),
    observability: observability(), sensitiveIntegrations: sensitiveIntegrations(),
    modelApproval: { status: 'go', approvedBy: 'human', evidence: 'approved spec' },
    codingGuidelines: { assumptions: [], successCriteria: ['tests'], scopeReview: 'scope', unverified: [], review: { status: 'go', evidence: 'reviewed' } },
    checks: [{ command: 'npm test', status: 'go', evidence: 'log' }], acCoverage: { 'AC-01': { tests: ['t'], status: 'go' } },
    socketPattern: { status: 'go', evidence: 'log' },
    visualFidelity: visual(),
    frontendBusinessRules: { status: 'go', evidence: 'log', contract: 'approved spec', review: { status: 'go', evidence: 'ok' } } };
  for (const bad of [{ status: 'pending' }, { command: '' }, { result: '<result>' }, { coverage: { happy: 'x', validation: '', error: 'y' } }]) {
    const next = decide({ story: us({ version: '1.0.0' }), contractsMode: 'repo', runRecord: { ...record, testing: { ...testing(), ...bad } } });
    assert.match(next.reason, /Mandatory testing evidence/);
  }
});

test('frontend visual fidelity: evidence blocks gates, partial needs human-accepted diffs, review is independent', () => {
  const record = {
    repo: 'frontend', gates: { readyForReview: 'go', dod: 'go' }, reviewer: 'distinct-reviewer', testing: testing(), observability: observability(), sensitiveIntegrations: sensitiveIntegrations(),
    frontendBusinessRules: { status: 'go', evidence: 'log', contract: 'approved spec', review: { status: 'go', evidence: 'ok' } },
    codingGuidelines: { assumptions: [], successCriteria: ['display'], scopeReview: 'UI', unverified: [], review: { status: 'go', evidence: 'ok' } },
    socketPattern: { status: 'go', evidence: 'log' }, checks: [{ command: 'npm test', status: 'go', evidence: 'log' }],
    acCoverage: { 'AC-01': { tests: ['t'], status: 'go' } },
  };
  const next = () => decide({ story: us({ version: '1.0.0' }), runRecord: record });
  assert.match(next().reason, /visual-fidelity/);
  record.visualFidelity = { ...visual(), status: 'partial', acceptedDiffs: [], review: undefined };
  assert.match(next().reason, /visual-fidelity/);
  record.visualFidelity = { ...visual(), status: 'partial', limits: { maxDiffRatio: 0.02 },
    acceptedDiffs: [{ id: 'd1', screen: 'order', reason: 'font hinting', acceptedBy: 'designer', evidence: 'ticket' }], review: undefined };
  assert.equal(next().step, 'review');
  assert.match(next().reason, /Visual fidelity/);
  record.visualFidelity.review = { status: 'go', evidence: 'reviewed accepted diffs' };
  assert.equal(next().step, 'approval');
});
