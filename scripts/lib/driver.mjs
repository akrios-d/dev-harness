// Pure decision logic: given the US text and the run-record, say what happens next.
import { checkCodingGuidelines } from '../../gates/coding-guidelines.mjs';
import { checkSecurityReview } from '../../gates/security-review.mjs';
import { checkFrontendBusinessRulesEvidence } from '../../gates/frontend-business-rules.mjs';
import { checkSpringConfigYamlEvidence } from '../../gates/spring-config-yaml.mjs';
import { checkTestingEvidence } from '../../gates/test-presence.mjs';
import { checkObservabilityEvidence } from '../../gates/observability.mjs';
import { checkSensitiveIntegrationsEvidence } from '../../gates/sensitive-data.mjs';

const field = (text, name) => {
  const m = text.match(new RegExp(`^- ${name}:\\s*\`?([^\`\\n]*)\`?\\s*$`, 'mi'));
  return m ? m[1].trim() : '';
};

export function parseUs(text) {
  const acs = [...text.matchAll(/^- (AC-\d+):\s*(\S.*)$/gm)].map((m) => ({ id: m[1], text: m[2] }));
  return {
    module: field(text, 'Module'),
    impact: field(text, 'Contract impact').toLowerCase(),
    contractVersion: field(text, 'Contract version'),
    readiness: field(text, 'Readiness').toLowerCase(),
    acs,
  };
}

export function readiness(us) {
  const blockers = [];
  if (!us.module || us.module.startsWith('<')) blockers.push('Module is not named');
  if (!['new', 'changed', 'none'].includes(us.impact)) blockers.push('Contract impact must be new, changed or none');
  if (us.readiness === 'blocked') blockers.push('Story is blocked (see Blockers section)');
  if (us.acs.length === 0) blockers.push('No acceptance criteria (AC-nn: text)');
  return { go: blockers.length === 0, blockers };
}

const isVersion = (v) => /^\d+\.\d+\.\d+$/.test(v) && v !== '0.0.0';

export function decide({ usText, runRecord, contractsMode = 'repo' }) {
  if (!usText) return { step: 'blocked', role: 'human', reason: 'US file not found in contracts/functional' };
  const us = parseUs(usText);
  const r = readiness(us);
  if (!r.go) return { step: 'readiness', role: 'lead', status: 'no-go', blockers: r.blockers };
  if (us.impact !== 'none' && !isVersion(us.contractVersion)) {
    return { step: 'model', role: 'analyst', reason: contractsMode === 'backend'
      ? 'Contract change needs an approved spec version in backend/openapi and docs, then Maven generation.'
      : 'Contract change needs a published contract version (PR to contracts, human approval, CI publish).' };
  }
  if (contractsMode === 'backend' && us.impact !== 'none') {
    const approval = runRecord?.modelApproval;
    if (approval?.status !== 'go' || !approval.approvedBy?.trim() || !approval.evidence?.trim()) {
      return { step: 'model', role: 'human', reason: 'Backend-owned contract changes require recorded human model approval before implementation; a spec version is not approval.' };
    }
  }
  const g = runRecord?.gates ?? {};
  if (!runRecord) return { step: 'implement', role: 'backend|frontend', contractVersion: us.contractVersion || null };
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
  return { step: 'delivery', role: 'delivery' };
}
