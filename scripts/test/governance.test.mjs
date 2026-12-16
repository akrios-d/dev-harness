import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evidenceArtifact, verifyContractRelease, verifyEvidenceArtifacts, verifyReviewFindings } from '../lib/evidence-facts.mjs';
import { checkChanges, snapshotChanges } from '../lib/change-guard.mjs';
import { planCorrection, MAX_CORRECTION_ATTEMPTS } from '../lib/correction-policy.mjs';
import { READINESS_RUBRIC, readinessBand, scoreReadiness, verifyReadinessScore, verifyStoryApproval } from '../lib/readiness-score.mjs';
import { prepareTaskContext } from '../lib/task-context.mjs';
import { startRun } from '../lib/execution-telemetry.mjs';
import { decide } from '../lib/driver.mjs';

const STORY = `# US-001
- Module: \`orders\`
- Contract impact: changed
- Contract version: 1.2.0
- Readiness: approved
- AC-01: The order result is displayed
`;

test('shared CLI entrypoints execute from a harness path containing spaces', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'harness-cli-path-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const copied = join(root, 'harness with spaces');
  mkdirSync(copied);
  cpSync(new URL('../lib/', import.meta.url), join(copied, 'lib'), { recursive: true });
  for (const script of ['readiness-score', 'evidence', 'task-context', 'change-guard', 'execution-telemetry']) {
    copyFileSync(new URL(`../${script}.mjs`, import.meta.url), join(copied, `${script}.mjs`));
    const result = spawnSync(process.execPath, [join(copied, `${script}.mjs`), 'invalid-command'], { encoding: 'utf8' });
    assert.notEqual(result.status, 0, `${script} must not silently skip main`);
    assert.match(result.stderr, /Usage:/);
  }
});

function fixture(t, { repo = 'backend', storyText = STORY, privateIgnore = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'harness-governance-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', root]);
  writeFileSync(join(root, '.gitignore'), privateIgnore ? 'private/\n' : '');
  mkdirSync(join(root, 'docs/functional'), { recursive: true });
  mkdirSync(join(root, 'evidence'), { recursive: true });
  writeFileSync(join(root, 'docs/functional/US-001.md'), storyText);
  writeFileSync(join(root, 'evidence/approval.md'), 'Human decision recorded for the current user story.\n');
  const record = {
    repo, us: 'US-001', evidenceArtifacts: [],
    humanApprovals: {
      readiness: { status: 'go', approvedBy: 'reviewer', evidence: 'approved current story', evidenceRef: 'story-approval' },
    },
  };
  const approval = evidenceArtifact({
    root, record, id: 'story-approval', kind: 'human-decision', path: 'evidence/approval.md',
    subjects: ['docs/functional/US-001.md'],
  });
  record.evidenceArtifacts.push(approval);
  return { root, record, storyText };
}

function completeAssessment() {
  return {
    criteria: Object.fromEntries(READINESS_RUBRIC.map((criterion) => [
      criterion.id,
      Object.fromEntries(criterion.items.map(([id]) => [id, {
        status: 'complete',
        sources: [{ id: 'user-story', anchor: 'AC-01', classification: 'fact' }],
      }])),
    ])),
  };
}

test('readiness score uses weighted evidence and exact unrounded thresholds', (t) => {
  assert.equal(READINESS_RUBRIC.reduce((sum, item) => sum + item.weight, 0), 100);
  assert.equal(readinessBand(49.999), 'blocked');
  assert.equal(readinessBand(50), 'refinement-required');
  assert.equal(readinessBand(84.999), 'refinement-required');
  assert.equal(readinessBand(85), 'eligible-pending-approvals');

  const { root, record, storyText } = fixture(t);
  const partial = completeAssessment();
  for (const criterion of READINESS_RUBRIC) {
    for (const [id] of criterion.items) partial.criteria[criterion.id][id].status = 'partial';
  }
  const score = scoreReadiness({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment: partial });
  assert.equal(score.score.score, 50);
  assert.equal(score.score.threshold, 'refinement-required');
  assert.equal(score.score.criteria.reduce((sum, criterion) => sum + criterion.contribution, 0), 50);
});

test('readiness evaluation binds approvals to the current story and detects stale changes', (t) => {
  const { root, record, storyText } = fixture(t);
  const scored = scoreReadiness({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment: completeAssessment() });
  assert.equal(scored.ok, true, scored.findings.join('; '));
  assert.equal(scored.score.score, 100);
  record.readinessAssessment = scored.score;
  const verifiedScore = verifyReadinessScore({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md' });
  assert.equal(verifiedScore.ok, true, JSON.stringify(verifiedScore));
  assert.equal(verifyStoryApproval({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md' }).ok, true);

  const changedStory = `${storyText}\n- AC-02: A different outcome\n`;
  writeFileSync(join(root, 'docs/functional/US-001.md'), changedStory);
  assert.equal(verifyReadinessScore({ root, record, usText: changedStory, usPath: 'docs/functional/US-001.md' }).ok, false);
  assert.equal(verifyStoryApproval({ root, record, usText: changedStory, usPath: 'docs/functional/US-001.md' }).ok, false);
});

test('high score cannot override a missing mandatory item or critical contradiction', (t) => {
  const { root, record, storyText } = fixture(t);
  const missing = completeAssessment();
  missing.criteria.acceptanceCriteria.observable.status = 'missing';
  const missingResult = scoreReadiness({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment: missing });
  assert.ok(missingResult.score.score > 85);
  assert.equal(missingResult.score.status, 'blocked');
  assert.ok(missingResult.score.mandatoryBlockers.includes('acceptanceCriteria.observable'));

  const contradictory = completeAssessment();
  contradictory.criteria.acceptanceCriteria.boundaries.status = 'contradictory';
  const contradictionResult = scoreReadiness({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment: contradictory });
  assert.ok(contradictionResult.score.score > 85);
  assert.equal(contradictionResult.score.status, 'blocked');
  assert.deepEqual(contradictionResult.score.criticalContradictions, ['acceptanceCriteria.boundaries']);
});

test('readiness rejects unlinked sources and proposed requirements as evidence', (t) => {
  const { root, record, storyText } = fixture(t);
  writeFileSync(join(root, 'docs/functional/US-OTHER.md'), '# US-OTHER\n- AC: Different story rule\n');
  record.readinessSources = [{
    id: 'other-story', path: 'docs/functional/US-OTHER.md', approvalStatus: 'approved', approvedBy: 'reviewer',
    linkedUserStories: ['US-OTHER'], sha256: evidenceArtifact({
      root, record, id: 'other-story-proof', kind: 'human-decision', path: 'evidence/approval.md',
      subjects: ['docs/functional/US-OTHER.md'],
    }).subjects[0].sha256,
    evidenceRef: 'other-story-proof',
  }];
  record.evidenceArtifacts.push(record.readinessSources[0] && {
    ...evidenceArtifact({ root, record, id: 'other-story-proof', kind: 'human-decision', path: 'evidence/approval.md', subjects: ['docs/functional/US-OTHER.md'] }),
  });
  const assessment = completeAssessment();
  assessment.criteria.statesAndErrors.errors.sources = [{ id: 'other-story', anchor: '- AC: Different story rule', classification: 'fact' }];
  const unrelated = scoreReadiness({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment });
  assert.equal(unrelated.ok, false);
  assert.match(unrelated.findings.join('\n'), /not explicitly linked to US-001/);

  record.readinessSources = [{
    id: 'proposal', path: 'docs/functional/US-001.md', approvalStatus: 'proposed',
    linkedUserStories: ['US-001'], sha256: record.evidenceArtifacts[0].subjects[0].sha256,
  }];
  assessment.criteria.acceptanceCriteria.observable.sources = [{ id: 'proposal', anchor: 'AC-01', classification: 'fact' }];
  const proposal = scoreReadiness({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment });
  assert.equal(proposal.score.status, 'blocked');
  assert.equal(proposal.score.criteria[0].checks[0].value, 0);
  assert.ok(proposal.score.proposedEvidence.length > 0);
});

test('a high score based on approved linked sources still cannot approve a proposed user story', (t) => {
  const proposedStory = STORY.replace('- Readiness: approved', '- Readiness: proposed (not approved by a human)');
  const { root, record } = fixture(t, { storyText: proposedStory });
  record.humanApprovals.readiness = { status: 'pending', approvedBy: '', evidence: '', evidenceRef: null };
  record.evidenceArtifacts = [];
  writeFileSync(join(root, 'docs/requirements.md'), '# Approved requirements\n- Outcome: order result is displayed\n');
  writeFileSync(join(root, 'evidence/requirements-approval.md'), 'Human decision for requirements source.\n');
  record.evidenceArtifacts.push(evidenceArtifact({
    root, record, id: 'requirements-approval', kind: 'human-decision',
    path: 'evidence/requirements-approval.md', subjects: ['docs/requirements.md'],
  }));
  record.readinessSources = [{
    id: 'requirements', path: 'docs/requirements.md', approvalStatus: 'approved', approvedBy: 'reviewer',
    linkedUserStories: ['US-001'], evidenceRef: 'requirements-approval',
    sha256: evidenceArtifact({
      root, record, id: 'requirements-hash', kind: 'contract', path: 'docs/requirements.md',
      subjects: ['docs/requirements.md'],
    }).subjects[0].sha256,
  }];
  const assessment = completeAssessment();
  for (const criterion of READINESS_RUBRIC) {
    for (const [id] of criterion.items) {
      assessment.criteria[criterion.id][id].sources = [{
        id: 'requirements', anchor: 'Outcome', classification: 'fact',
      }];
    }
  }
  record.readinessAssessment = scoreReadiness({
    root, record, usText: proposedStory, usPath: 'docs/functional/US-001.md', assessment,
  }).score;
  assert.equal(record.readinessAssessment.score, 100);
  const next = decide({
    usText: proposedStory, runRecord: record, root, usPath: 'docs/functional/US-001.md', usRepository: 'backend',
  });
  assert.equal(next.step, 'approval');
  assert.equal(next.role, 'human');
  assert.match(next.reason, /not human-approved/);
});

test('readiness evaluation can use an explicitly configured sibling backend source without copying it', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'harness-cross-repo-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const backend = join(root, '..', `${root.split('/').at(-1)}-backend`);
  t.after(() => rmSync(backend, { recursive: true, force: true }));
  mkdirSync(join(root, 'evidence'), { recursive: true });
  mkdirSync(join(backend, 'docs/functional'), { recursive: true });
  writeFileSync(join(backend, 'docs/functional/US-001.md'), STORY);
  writeFileSync(join(root, 'evidence/approval.md'), 'Human decision for backend user story.\n');
  const record = {
    repo: 'frontend', us: 'US-001', userStoryRepository: 'backend',
    evidenceRoots: { backend: `../${backend.split('/').at(-1)}` }, evidenceArtifacts: [],
    humanApprovals: {
      readiness: { status: 'go', approvedBy: 'reviewer', evidence: 'approved', evidenceRef: 'story-approval' },
    },
  };
  record.evidenceArtifacts.push(evidenceArtifact({
    root, record, id: 'story-approval', kind: 'human-decision', path: 'evidence/approval.md',
    subjects: [{ path: 'docs/functional/US-001.md', repository: 'backend' }],
  }));
  const scored = scoreReadiness({
    root, record, usText: STORY, usPath: 'docs/functional/US-001.md', usRepository: 'backend', assessment: completeAssessment(),
  });
  assert.equal(scored.ok, true, scored.findings.join('; '));
  assert.equal(scored.score.score, 100);
  const recordFile = join(root, 'run-record.json');
  const assessmentFile = join(root, 'assessment.json');
  writeFileSync(recordFile, JSON.stringify({ ...record, userStoryRepository: 'frontend' }));
  writeFileSync(assessmentFile, JSON.stringify(completeAssessment()));
  const output = execFileSync(process.execPath, [
    fileURLToPath(new URL('../readiness-score.mjs', import.meta.url)), 'evaluate',
    '--root', root, '--record', recordFile, '--assessment', assessmentFile,
    '--us', 'docs/functional/US-001.md', '--us-repository', 'backend',
  ], { encoding: 'utf8' });
  assert.equal(JSON.parse(output).ok, true);
  assert.equal(JSON.parse(readFileSync(recordFile, 'utf8')).readinessAssessment.score, 100);
});

test('N/A requires a reason, reviewer, and decision evidence bound to the current story', (t) => {
  const { root, record, storyText } = fixture(t);
  const assessment = completeAssessment();
  assessment.criteria.statesAndErrors.alternatives = {
    status: 'not-applicable', reason: 'No alternatives apply to this deterministic state flow.',
    reviewedBy: 'reviewer', reviewEvidenceRef: 'story-approval',
  };
  const accepted = scoreReadiness({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment });
  assert.equal(accepted.score.criteria.find((item) => item.id === 'statesAndErrors').checks[2].value, null);
  assessment.criteria.statesAndErrors.alternatives.reviewEvidenceRef = null;
  const rejected = scoreReadiness({ root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment });
  assert.match(rejected.score.criteria.find((item) => item.id === 'statesAndErrors').checks[2].findings.join('\n'), /human-decision evidence/);
  const allNotApplicable = completeAssessment();
  for (const [id] of READINESS_RUBRIC.find((item) => item.id === 'dependenciesAndNfr').items) {
    allNotApplicable.criteria.dependenciesAndNfr[id] = {
      status: 'not-applicable', reason: 'Reviewed as not applicable to this fixture.',
      reviewedBy: 'reviewer', reviewEvidenceRef: 'story-approval',
    };
  }
  const omittedCriterion = scoreReadiness({
    root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment: allNotApplicable,
  });
  assert.equal(omittedCriterion.score.criteria.find((item) => item.id === 'dependenciesAndNfr').contribution, 0);
  assert.equal(omittedCriterion.score.score, 90);
});

test('evidence invalidation is limited to claims whose artifact or validated subject changed', (t) => {
  const { root, record } = fixture(t);
  writeFileSync(join(root, 'evidence/test.log'), 'tests pass\n');
  record.checks = [
    { status: 'go', evidence: 'test output', evidenceRef: 'affected' },
    { status: 'go', evidence: 'approval note', evidenceRef: 'unrelated' },
  ];
  record.evidenceArtifacts.push(
    evidenceArtifact({ root, record, id: 'affected', kind: 'test', path: 'evidence/test.log', subjects: ['docs/functional/US-001.md'] }),
    evidenceArtifact({ root, record, id: 'unrelated', kind: 'human-decision', path: 'evidence/approval.md', subjects: ['evidence/approval.md'] }),
  );
  writeFileSync(join(root, 'docs/functional/US-001.md'), `${STORY}\n- AC-02: Changed\n`);
  const result = verifyEvidenceArtifacts(record, root);
  assert.equal(result.validIds.has('unrelated'), true, JSON.stringify({ valid: [...result.validIds], errors: [...result.artifactErrors] }));
  assert.equal(result.validIds.has('affected'), false);
  assert.equal(result.findings.some((finding) => finding.includes('checks.0')), true, JSON.stringify(result.findings));
  assert.equal(result.findings.some((finding) => finding.includes('checks.1')), false);
});

test('review proof accepts verifiable evidence and leaves gaps for human decisions', (t) => {
  const { root, record } = fixture(t);
  const commandPath = 'evidence/test.log';
  writeFileSync(join(root, commandPath), 'test command passed\n');
  const commandProof = evidenceArtifact({
    root, record, id: 'test-proof', kind: 'command-log', path: commandPath,
    subjects: ['docs/functional/US-001.md'], command: 'node --test', exitCode: 0,
  });
  record.evidenceArtifacts.push(commandProof);
  const evidence = verifyEvidenceArtifacts(record, root);
  const result = verifyReviewFindings([
    { id: 'REV-1', proof: { command: 'node --test exited 0' }, evidenceRef: 'test-proof', status: 'resolved', resolutionEvidenceRef: 'test-proof' },
    { id: 'REV-2', proof: { gap: 'No runtime evidence available' }, status: 'open', humanDecisionRequired: true },
  ], evidence);
  assert.equal(result.ok, true);
  assert.deepEqual(result.humanDecisions, ['REV-2']);
  const invalid = verifyReviewFindings([{ id: 'REV-3', proof: { test: 'passes' }, status: 'resolved', evidenceRef: 'missing' }], evidence);
  assert.equal(invalid.ok, false);
});

test('contract release requires human approval and both generated artifacts from its exact revision', (t) => {
  const { root, record } = fixture(t);
  record.modelApproval = {
    status: 'go', approvedBy: 'reviewer', evidence: 'approved OpenAPI revision',
    evidenceRef: 'model-approval', sourcePath: 'openapi/orders.yaml', revision: '',
    approvedVersion: '1.2.0',
  };
  mkdirSync(join(root, 'openapi'), { recursive: true });
  mkdirSync(join(root, 'target/generated-sources'), { recursive: true });
  mkdirSync(join(root, 'target/generated-clients'), { recursive: true });
  writeFileSync(join(root, 'openapi/orders.yaml'), 'openapi: 3.1.0\ninfo:\n  version: 1.2.0\n');
  writeFileSync(join(root, 'evidence/model-approval.md'), 'Human approved OpenAPI revision.\n');
  writeFileSync(join(root, 'target/generated-sources/OrderDto.java'), 'class OrderDto {}\n');
  writeFileSync(join(root, 'target/generated-clients/orders.ts'), 'export interface Order {}\n');
  const sourceHash = evidenceArtifact({
    root, record, id: 'source-hash', kind: 'contract', path: 'openapi/orders.yaml',
    subjects: ['openapi/orders.yaml'],
  }).subjects[0].sha256;
  record.modelApproval.revision = sourceHash;
  const artifacts = [
    evidenceArtifact({ root, record, id: 'model-approval', kind: 'human-decision', path: 'evidence/model-approval.md', subjects: ['openapi/orders.yaml'] }),
    evidenceArtifact({ root, record, id: 'java-dto', kind: 'contract', path: 'target/generated-sources/OrderDto.java', subjects: ['openapi/orders.yaml'] }),
    evidenceArtifact({ root, record, id: 'typescript-client', kind: 'contract', path: 'target/generated-clients/orders.ts', subjects: ['openapi/orders.yaml'] }),
  ];
  record.evidenceArtifacts.push(...artifacts);
  record.contractGeneration = {
    status: 'go', sourceRevision: sourceHash, javaArtifactRef: 'java-dto', typescriptArtifactRef: 'typescript-client',
  };
  assert.equal(verifyContractRelease(record, root, '1.2.0').ok, true);
  record.contractGeneration.typescriptArtifactRef = null;
  assert.equal(verifyContractRelease(record, root, '1.2.0').ok, false);
});

test('driver enforces readiness scoring and contract-release prerequisites before dependent implementation', (t) => {
  const { root, record, storyText } = fixture(t, { privateIgnore: true });
  mkdirSync(join(root, 'private/harness-runs'), { recursive: true });
  const runRecordPath = 'private/harness-runs/US-001.json';
  record.readinessAssessment = scoreReadiness({
    root, record, usText: storyText, usPath: 'docs/functional/US-001.md', assessment: completeAssessment(),
  }).score;
  record.modelApproval = {
    status: 'go', approvedBy: 'reviewer', evidence: 'model approved', evidenceRef: 'story-approval',
  };
  writeFileSync(join(root, runRecordPath), JSON.stringify(record));
  startRun({ root, recordPath: runRecordPath, runId: 'driver-run', at: '2026-01-01T00:00:00Z' });
  const activeRecord = JSON.parse(readFileSync(join(root, runRecordPath), 'utf8'));
  snapshotChanges({ root, record: activeRecord, runId: 'driver-run' });
  const input = { usText: storyText, runRecord: activeRecord, contractsMode: 'backend', root, usPath: 'docs/functional/US-001.md', usRepository: 'backend' };
  const blocked = decide(input);
  assert.equal(blocked.step, 'model');
  assert.equal(blocked.status, 'blocked');
  assert.match(blocked.blockers.join('\n'), /Java DTOs and TypeScript client/);

  delete activeRecord.readinessAssessment;
  const unscored = decide(input);
  assert.equal(unscored.step, 'readiness-score');
  assert.equal(unscored.status, 'pending');
});

test('context manifest contains approved references only and rejects unlinked sources', (t) => {
  const { root, record } = fixture(t, { privateIgnore: true });
  mkdirSync(join(root, '.github/skills/client-rules/references'), { recursive: true });
  writeFileSync(join(root, '.github/skills/client-rules/references/naming.md'), '---\ntitle: Naming conventions\napplies-to: backend, reviewer\n---\nSecret body text\n');
  writeFileSync(join(root, '.github/skills/client-rules/references/other.md'), '---\ntitle: Frontend only\napplies-to: frontend\n---\nbody\n');
  record.contextSources = [{
    id: 'story', path: 'docs/functional/US-001.md', sha256: record.evidenceArtifacts[0].subjects[0].sha256,
    approvalStatus: 'approved', approvedBy: 'reviewer', evidenceRef: 'story-approval', linkedUserStories: ['US-001'],
    anchors: ['- AC-01: The order result is displayed'],
  }];
  const result = prepareTaskContext({ root, record, runId: 'run-context' });
  const manifest = readFileSync(join(root, result.manifest), 'utf8');
  assert.match(manifest, /SHA-256/);
  assert.equal(result.clientRuleCount, record.repo === 'backend' ? 1 : 0);
  if (record.repo === 'backend') assert.match(manifest, /Naming conventions/);
  assert.doesNotMatch(manifest, /Frontend only|Secret body text/);
  assert.doesNotMatch(manifest, /The order result is displayed/);
  record.contextSources[0].linkedUserStories = ['US-OTHER'];
  assert.throws(() => prepareTaskContext({ root, record, runId: 'run-unlinked' }), /not approved and linked/);
  assert.equal(existsSync(join(root, 'private/harness-context/US-001/run-unlinked.md')), false);
});

test('change guard pauses on new or modified untracked files without reverting them in a repository with no commit', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'harness-guard-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', root]);
  writeFileSync(join(root, '.gitignore'), 'private/\n');
  mkdirSync(join(root, '.harness'), { recursive: true });
  const recordPath = '.harness/run.json';
  const record = { us: 'US-001', repo: 'backend', scope: { allowedPaths: ['src/allowed'] } };
  writeFileSync(join(root, recordPath), JSON.stringify(record));
  mkdirSync(join(root, 'src/allowed'), { recursive: true });
  writeFileSync(join(root, 'src/allowed/initial.java'), 'class Initial {}\n');
  writeFileSync(join(root, 'existing.java'), 'class Existing {}\n');
  startRun({ root, recordPath, runId: 'guard-run', at: '2026-01-01T00:00:00Z' });
  snapshotChanges({ root, record, runId: 'guard-run' });
  writeFileSync(join(root, 'existing.java'), 'class Existing { int changed; }\n');
  writeFileSync(join(root, 'new.java'), 'class New {}\n');
  writeFileSync(join(root, 'src/allowed/initial.java'), 'class Initial { int permitted; }\n');
  const result = checkChanges({ root, record, runId: 'guard-run' });
  assert.equal(result.status, 'paused-human-decision');
  assert.deepEqual(result.unexpected.map((item) => item.path).sort(), ['existing.java', 'new.java']);
  assert.equal(readFileSync(join(root, 'new.java'), 'utf8'), 'class New {}\n');
});

test('correction attempts are bounded and unresolved failures escalate without removal', () => {
  assert.equal(planCorrection({ attempts: 0, failures: [] }), null);
  assert.equal(planCorrection({ attempts: 0, failures: [{ id: 'GATE-1', status: 'open' }] }).attempt, 1);
  const exhausted = planCorrection({ attempts: MAX_CORRECTION_ATTEMPTS, failures: [{ id: 'GATE-1', status: 'open' }] });
  assert.equal(exhausted.step, 'approval');
  assert.equal(exhausted.status, 'blocked');
  assert.equal(exhausted.failures[0].id, 'GATE-1');
});
