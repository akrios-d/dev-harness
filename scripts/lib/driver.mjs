// Pure decision logic: given the loaded OpenSpec change and the run-record, say what happens next.
import { checkCodingGuidelines } from '../../gates/coding-guidelines.mjs';
import { checkSecurityReview } from '../../gates/security-review.mjs';
import { checkFrontendBusinessRulesEvidence } from '../../gates/frontend-business-rules.mjs';
import { checkVisualFidelityEvidence } from '../../gates/visual-fidelity.mjs';
import { checkSpringConfigYamlEvidence } from '../../gates/spring-config-yaml.mjs';
import { checkTestingEvidence } from '../../gates/test-presence.mjs';
import { checkObservabilityEvidence } from '../../gates/observability.mjs';
import { checkSensitiveIntegrationsEvidence } from '../../gates/sensitive-data.mjs';
import { planCorrection } from './correction-policy.mjs';
import { verifyContractRelease, verifyEvidenceArtifacts, verifyReviewFindings } from './evidence-facts.mjs';
import { verifyReadinessScore, verifyStoryApproval } from './readiness-score.mjs';
import { checkChanges } from './change-guard.mjs';

// A story is the loaded OpenSpec change (see openspec.mjs loadChange): { id, path, sha256, module, impact, readiness, acs, blockers }.
export function readiness(story) {
  const blockers = [];
  if (!story.module || story.module.startsWith('<')) blockers.push('Module is not named');
  if (!['new', 'changed', 'none'].includes(story.impact)) blockers.push('Contract impact must be new, changed or none');
  if (story.readiness === 'blocked') blockers.push('Change is blocked (see blockers)', ...(story.blockers ?? []));
  if (story.acs.length === 0) blockers.push('No acceptance criteria (scenarios in ADDED/MODIFIED requirements)');
  return { go: blockers.length === 0, blockers };
}

const isVersion = (v) => /^\d+\.\d+\.\d+$/.test(v) && v !== '0.0.0';

export function decide({
  story, runRecord, contractsMode = 'repo', evidenceValidation = null, reviewProofValidation = null,
  root = null, runId = null, changeRepository = runRecord?.changeRepository ?? runRecord?.userStoryRepository ?? runRecord?.repo,
  contractVersion = runRecord?.contractVersion ?? '',
}) {
  if (story?.status === 'archived') return { step: 'archived', role: 'human', reason: 'Change is archived; run `intake --verify-archive` (verify-only: the approved AS IS baseline is never edited or merged by the harness).' };
  if (!story || story.status !== 'active') return { step: 'blocked', role: 'human', reason: `OpenSpec change not found or invalid${story?.errors?.length ? `: ${story.errors.join('; ')}` : ''}` };
  if (story.baselineBlockers?.length) {
    return { step: 'baseline', role: 'human', status: 'pending', reason: 'The AS IS baseline of every affected capability must be human-approved and hash-fresh before any TO BE work; a TO BE approval never replaces it.', blockers: story.baselineBlockers };
  }
  const us = { ...story, contractVersion };
  const usPath = story.path;
  const r = readiness(us);
  if (!r.go) return { step: 'readiness', role: 'lead', status: 'no-go', blockers: r.blockers };
  if (runRecord && root) {
    evidenceValidation ??= verifyEvidenceArtifacts(runRecord, root);
  }
  if (runRecord && evidenceValidation && !evidenceValidation.ok) {
    return { step: 'evidence', role: 'human', status: 'blocked', reason: 'Run-record claims need current, verifiable artifacts before the driver can advance.', blockers: evidenceValidation.findings };
  }
  if (runRecord && reviewProofValidation == null && root && runRecord.reviewFindings !== undefined) {
    reviewProofValidation = verifyReviewFindings(runRecord.reviewFindings, evidenceValidation ?? verifyEvidenceArtifacts(runRecord, root));
  }
  if (runRecord && reviewProofValidation && !reviewProofValidation.ok) {
    return { step: 'review', role: 'human', status: 'blocked', reason: 'Review findings need verifiable proof and explicit resolution evidence.', blockers: reviewProofValidation.findings };
  }
  if (reviewProofValidation?.humanDecisions?.length) {
    return { step: 'approval', role: 'human', status: 'pending', reason: 'Review gaps require a human decision; no decision is inferred.', blockers: reviewProofValidation.humanDecisions };
  }
  if (root && usPath) {
    if (!runRecord) {
      return { step: 'readiness-score', role: 'lead', status: 'pending', reason: 'Create a run-record and evaluate the evidence-linked readiness checklist before implementation.' };
    }
    const score = verifyReadinessScore({ root, record: runRecord, story, changeRepository });
    if (!score.ok) {
      const missing = score.findings.includes('readiness assessment has not been evaluated');
      return {
        step: 'readiness-score', role: missing ? 'lead' : 'human', status: missing ? 'pending' : 'blocked',
        reason: missing ? 'Evaluate the deterministic, source-linked readiness checklist before proceeding.' : 'Readiness score or its evidence is invalid/stale; resolve findings and re-evaluate.',
        blockers: score.findings,
      };
    }
    if (score.score.threshold === 'blocked') {
      return { step: 'readiness', role: 'lead', status: 'no-go', score: score.score.score, reason: 'Readiness score is below 50; implementation is blocked.' };
    }
    if (score.score.threshold === 'refinement-required') {
      return { step: 'refinement', role: 'agent|human', status: 'pending', score: score.score.score, reason: 'Readiness score is 50 to below 85; AI may organize gaps and questions, then a human must decide and approve changes.', blockers: score.score.findings };
    }
    const approval = verifyStoryApproval({ root, record: runRecord, story, changeRepository });
    if (!approval.ok) {
      return { step: 'approval', role: 'human', status: 'pending', reason: approval.reason, blockers: approval.findings };
    }
    const activeRunId = runId ?? runRecord.executionTelemetry?.runs?.at(-1)?.runId;
    if (!activeRunId) {
      return { step: 'change-guard', role: 'lead', status: 'blocked', reason: 'Start a telemetry run and capture a content baseline before model or implementation changes.' };
    }
    let guard;
    try {
      guard = checkChanges({ root, record: runRecord, runId: activeRunId });
    } catch (error) {
      return { step: 'change-guard', role: 'lead', status: 'blocked', reason: `Unable to verify the change-guard state: ${error.message}` };
    }
    if (guard.status !== 'clear') {
      return {
        step: 'change-guard', role: 'human', status: guard.status === 'blocked' ? 'blocked' : 'pending',
        reason: guard.reason ?? 'Change-guard baseline is unavailable; no scope decision can be made.',
        blockers: guard.unexpected ?? [],
      };
    }
  }
  if (us.impact !== 'none' && !isVersion(us.contractVersion)) {
    return { step: 'model', role: 'analyst', reason: contractsMode === 'backend'
      ? 'Contract change needs an approved spec version in backend/openapi and docs, then Maven generation.'
      : 'Contract change needs a published contract version (PR to contracts, human approval, CI publish).' };
  }
  if (contractsMode === 'backend' && us.impact !== 'none') {
    const approval = runRecord?.modelApproval;
    if (approval?.status !== 'go' || !approval.approvedBy?.trim() || !approval.evidence?.trim() || !approval.evidenceRef) {
      return { step: 'model', role: 'human', reason: 'Backend-owned contract changes require recorded human model approval before implementation; a spec version is not approval.' };
    }
  }
  if (root && runRecord && ['backend', 'frontend'].includes(runRecord.repo) && us.impact !== 'none') {
    const release = verifyContractRelease(runRecord, root, us.contractVersion);
    if (!release.ok) {
      return { step: 'model', role: 'human', status: 'blocked', reason: 'Implementation is blocked until model approval and generated Java/TypeScript artifacts match the current contract revision.', blockers: release.findings };
    }
  }
  const g = runRecord?.gates ?? {};
  if (!runRecord) return { step: 'implement', role: 'backend|frontend', contractVersion: us.contractVersion || null };
  const correction = planCorrection(runRecord.recovery);
  if (correction) return correction;
  if (g.readyForReview !== 'go') return { step: 'gates', role: 'lead', reason: 'Run gates and fix until green.' };
  if (!['backend', 'frontend', 'contracts'].includes(runRecord.repo)) {
    return { step: 'gates', role: 'lead', reason: 'Record repo as backend, frontend or contracts; an absent/unknown repo cannot bypass mandatory evidence.' };
  }
  const evidence = checkCodingGuidelines(runRecord, us.acs.map((ac) => ac.id));
  if (!evidence.ok) return { step: 'gates', role: 'lead', reason: 'Mandatory coding-guidelines evidence is incomplete.', blockers: evidence.findings };
  if (['backend', 'frontend'].includes(runRecord.repo) && (!['go', 'not-applicable'].includes(runRecord.socketPattern?.status) || !runRecord.socketPattern?.evidence?.trim())) {
    return { step: 'gates', role: 'lead', reason: 'Mandatory Socket Pattern gate evidence is pending.' };
  }
  if (runRecord.repo === 'backend') {
    const config = checkSpringConfigYamlEvidence(runRecord);
    if (!config.ok) return { step: 'gates', role: 'lead', reason: 'Mandatory spring-config-yaml evidence is incomplete or failing.', blockers: config.findings };
    const security = checkSecurityReview(runRecord);
    if (!security.ok) return { step: 'gates', role: 'lead', reason: 'Mandatory backend-security-review evidence is incomplete or its verdict blocks review.', blockers: security.findings };
  }
  if (runRecord.repo === 'frontend') {
    const ownership = checkFrontendBusinessRulesEvidence(runRecord);
    if (!ownership.ok) return { step: 'gates', role: 'lead', reason: 'Mandatory frontend-business-rules evidence is incomplete or failing.', blockers: ownership.findings };
    const visual = checkVisualFidelityEvidence(runRecord);
    if (!visual.ok) return { step: 'gates', role: 'lead', reason: 'Mandatory visual-fidelity evidence (layout vs approved reference, accessibility) is incomplete or failing.', blockers: visual.findings };
  }
  if (['backend', 'frontend'].includes(runRecord.repo)) {
    const testing = checkTestingEvidence(runRecord);
    if (!testing.ok) return { step: 'gates', role: 'lead', reason: 'Mandatory testing evidence (per-screen/module tests, happy/validation/error coverage) is incomplete or failing.', blockers: testing.findings };
    const observability = checkObservabilityEvidence(runRecord);
    if (!observability.ok) return { step: 'gates', role: 'lead', reason: 'Mandatory observability evidence is incomplete or failing.', blockers: observability.findings };
  }
  if (['backend', 'frontend', 'contracts'].includes(runRecord.repo)) {
    const sensitive = checkSensitiveIntegrationsEvidence(runRecord);
    if (!sensitive.ok) return { step: 'gates', role: 'lead', reason: 'Mandatory sensitive-integrations evidence is incomplete or failing.', blockers: sensitive.findings };
  }
  if (!runRecord.reviewer) return { step: 'review', role: 'reviewer', reason: 'Use a context different from the author.' };
  if (runRecord.codingGuidelines?.review?.status !== 'go' || !runRecord.codingGuidelines.review.evidence?.trim()) {
    return { step: 'review', role: 'reviewer', reason: 'Mandatory skill conformity needs review evidence.' };
  }
  if (runRecord.repo === 'backend' && (runRecord.securityReview?.review?.status !== 'go' || !runRecord.securityReview.review.evidence?.trim())) {
    return { step: 'review', role: 'reviewer', reason: 'Backend security review report needs independent reviewer verification evidence.' };
  }
  if (runRecord.repo === 'frontend' && (runRecord.frontendBusinessRules?.review?.status !== 'go' || !runRecord.frontendBusinessRules.review.evidence?.trim())) {
    return { step: 'review', role: 'reviewer', reason: 'Backend ownership of all business rules needs independent reviewer evidence; lexical success is not semantic proof.' };
  }
  if (runRecord.repo === 'frontend' && (runRecord.visualFidelity?.review?.status !== 'go' || !runRecord.visualFidelity.review.evidence?.trim())) {
    return { step: 'review', role: 'reviewer', reason: 'Visual fidelity needs independent reviewer evidence (accepted diffs, limits, not-applicable reasons); a passing report is not proof.' };
  }
  if (['backend', 'frontend'].includes(runRecord.repo) && (runRecord.observability?.review?.status !== 'go' || !runRecord.observability.review.evidence?.trim())) {
    return { step: 'review', role: 'reviewer', reason: 'Observability needs independent runtime and privacy verification evidence; the lexical gate is not proof.' };
  }
  if (['backend', 'frontend', 'contracts'].includes(runRecord.repo)
    && !checkSensitiveIntegrationsEvidence({ sensitiveIntegrations: runRecord.sensitiveIntegrations?.review }).ok) {
    return { step: 'review', role: 'reviewer', reason: 'Sensitive integration handling needs independent reviewer verification evidence; the lexical scan is not proof.' };
  }
  if (runRecord.conventionalCommit?.authorized && (runRecord.conventionalCommit.status !== 'go' || !runRecord.conventionalCommit.evidence?.trim())) {
    return { step: 'gates', role: 'lead', reason: 'Authorized commit needs Conventional Commits message-gate evidence.' };
  }
  if (g.dod !== 'go') return { step: 'approval', role: 'human', reason: 'DoD pending human approval.' };
  const dodApproval = runRecord.humanApprovals?.dod;
  if (dodApproval?.status !== 'go' || !dodApproval.approvedBy?.trim() || !dodApproval.evidence?.trim() || !dodApproval.evidenceRef) {
    return { step: 'approval', role: 'human', status: 'blocked', reason: 'A green DoD flag is not an approval; record the actual human decision and verifiable evidence.' };
  }
  return { step: 'delivery', role: 'delivery' };
}
