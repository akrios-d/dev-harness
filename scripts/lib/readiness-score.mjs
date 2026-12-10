import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { verifyEvidenceArtifacts } from './evidence-facts.mjs';

export const READINESS_RUBRIC = [
  {
    id: 'acceptanceCriteria', label: 'Acceptance criteria clarity and testability', weight: 25,
    items: [
      ['observable', 'Acceptance criteria describe observable outcomes'],
      ['testable', 'Each acceptance criterion can be verified'],
      ['boundaries', 'Relevant boundary and negative cases are identified'],
    ],
  },
  {
    id: 'rulesAndValidation', label: 'Rules and validation ownership', weight: 20,
    items: [
      ['rules', 'Known business rules and their backend ownership are stated'],
      ['validation', 'Input constraints and validation outcomes are sourced'],
      ['assumptions', 'Assumptions are separated from approved requirements'],
    ],
  },
  {
    id: 'contractAndData', label: 'Contract, data and integrations', weight: 20,
    items: [
      ['inputsOutputs', 'Required data inputs and outputs are identified'],
      ['contract', 'The applicable approved contract or the need to model one is referenced'],
      ['integrations', 'Integration capabilities and state are documented or justified N/A'],
    ],
  },
  {
    id: 'objectiveAndScope', label: 'Objective and scope', weight: 15,
    items: [
      ['outcome', 'User or business outcome is explicit'],
      ['boundaries', 'Included and excluded scope is explicit'],
    ],
  },
  {
    id: 'statesAndErrors', label: 'Errors, states and alternatives', weight: 10,
    items: [
      ['errors', 'Relevant error outcomes are stated'],
      ['states', 'Loading, empty, success and terminal states are covered where applicable'],
      ['alternatives', 'Fallbacks and alternatives are explicit or justified N/A'],
    ],
  },
  {
    id: 'dependenciesAndNfr', label: 'Dependencies, restrictions and NFRs', weight: 10,
    items: [
      ['dependencies', 'Dependencies and external prerequisites are identified'],
      ['restrictions', 'Security, privacy and operational restrictions are stated'],
      ['nfr', 'Applicable non-functional requirements are sourced or justified N/A'],
    ],
  },
];

const HASH = /^[a-f0-9]{64}$/;
const STATUS_VALUES = new Set(['complete', 'partial', 'missing', 'contradictory', 'not-applicable']);
const PRIVATE = /(^|\/)(?:private|node_modules|dist)(\/|$)/;
const MANDATORY = new Set([
  'acceptanceCriteria.observable', 'acceptanceCriteria.testable',
  'rulesAndValidation.rules', 'rulesAndValidation.validation',
  'contractAndData.inputsOutputs', 'contractAndData.contract',
  'objectiveAndScope.outcome', 'objectiveAndScope.boundaries',
]);

const hash = (value) => createHash('sha256').update(value).digest('hex');
const safeAnchor = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 120
  && !/[\u0000-\u001f\u007f]/.test(value)
  && !/(?:https?:\/\/|www\.)/i.test(value)
  && !/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(value)
  && !/\b(?:password|passwd|secret|token|api[_-]?key|client[_-]?secret)\s*[:=]/i.test(value)
  && !/\b\d{8,}\b/.test(value);
function pathFor(root, record, path, repository) {
  const repo = repository ?? record.repo;
  const configured = repo === record.repo ? null : record.evidenceRoots?.[repo];
  if (repo !== record.repo && (!configured || typeof configured !== 'string' || isAbsolute(configured))) return null;
  if (typeof path !== 'string' || isAbsolute(path) || path.split(/[\\/]/).includes('..') || PRIVATE.test(path)) return null;
  const base = configured ? resolve(root, configured) : resolve(root);
  const absolute = resolve(base, path);
  try {
    if (lstatSync(absolute).isSymbolicLink()) return null;
    const realBase = realpathSync(base);
    const realFile = realpathSync(absolute);
    const rel = relative(realBase, realFile).replace(/\\/g, '/');
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
    return { absolute, rel, repository: repo, base };
  } catch { return null; }
};
const sha256File = (root, record, path, repository) => {
  const location = pathFor(root, record, path, repository);
  if (!location) return null;
  try {
    const realBase = resolve(location.base);
    const realFile = resolve(location.absolute);
    const rel = relative(realBase, realFile);
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
    return hash(readFileSync(location.absolute));
  } catch { return null; }
};

function sourcesFor(record, root, usId, usPath, usText, usRepository, evidence) {
  const sources = new Map();
  const findings = [];
  const storyLocation = pathFor(root, record, usPath, usRepository);
  if (!storyLocation || !/^US-[A-Za-z0-9-]+\.md$/.test(storyLocation.rel.split('/').at(-1))) {
    return { sources, findings: ['user-story source path is invalid or outside the project'] };
  }
  const storyHash = sha256File(root, record, storyLocation.rel, usRepository);
  if (!storyHash) return { sources, findings: ['user-story source is missing or unreadable'] };
  if (readFileSync(storyLocation.absolute, 'utf8') !== usText) findings.push('provided user story text does not match the current file');
  const readiness = /^-\s*Readiness:\s*(.+)$/mi.exec(usText)?.[1]?.trim().toLowerCase() ?? '';
  const readinessApproval = record.humanApprovals?.readiness;
  const readinessEvidence = evidence.artifacts.get(readinessApproval?.evidenceRef);
  const storyApproved = /^approved(?:\s|$)/.test(readiness) && !/\bnot approved\b/.test(readiness)
    && readinessApproval?.status === 'go' && readinessApproval.approvedBy?.trim()
    && evidence.validIds.has(readinessApproval.evidenceRef) && readinessEvidence?.kind === 'human-decision'
    && readinessEvidence.subjects.some((subject) => subject.path === storyLocation.rel && subject.sha256 === storyHash
      && (subject.repository ?? record.repo) === usRepository);
  sources.set('user-story', {
    path: storyLocation.rel, repository: usRepository, sha256: storyHash, content: usText, linkedUserStories: [usId],
    evidenceRef: readinessApproval?.evidenceRef ?? null,
    approvalStatus: storyApproved ? 'approved' : /proposed|pending|draft|not approved/.test(readiness) ? 'proposed' : 'unknown',
  });
  for (const [index, source] of (record.readinessSources ?? []).entries()) {
    if (!source || typeof source.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(source.id) || sources.has(source.id)) {
      findings.push(`readinessSources[${index}] has a missing or duplicate id`);
      continue;
    }
    const repository = source.repository ?? record.repo;
    const location = pathFor(root, record, source.path, repository);
    if (!location) {
      findings.push(`readiness source ${source.id} is outside allowed project paths`);
      continue;
    }
    if (!Array.isArray(source.linkedUserStories) || !source.linkedUserStories.includes(usId)) {
      findings.push(`readiness source ${source.id} is not explicitly linked to ${usId}`);
      continue;
    }
    if (!HASH.test(source.sha256 ?? '') || sha256File(root, record, location.rel, repository) !== source.sha256) {
      findings.push(`readiness source ${source.id} is missing, changed or stale`);
      continue;
    }
    if (!['approved', 'proposed', 'derived-from-user-story'].includes(source.approvalStatus)) {
      findings.push(`readiness source ${source.id} has an invalid approval status`);
      continue;
    }
    if (source.approvalStatus === 'derived-from-user-story' &&
      (repository !== usRepository || location.rel !== storyLocation.rel || source.sha256 !== storyHash)) {
      findings.push(`readiness source ${source.id} is not the current user-story source`);
      continue;
    }
    if (source.approvalStatus === 'approved') {
      const approval = evidence.artifacts.get(source.evidenceRef);
      if (!source.approvedBy?.trim() || !evidence.validIds.has(source.evidenceRef) || approval?.kind !== 'human-decision' ||
        !approval.subjects.some((subject) => subject.path === location.rel && subject.sha256 === source.sha256
          && (subject.repository ?? record.repo) === repository)) {
        findings.push(`readiness source ${source.id} lacks current human approval evidence`);
        continue;
      }
    }
    sources.set(source.id, {
      path: location.rel, repository, sha256: source.sha256,
      content: readFileSync(location.absolute, 'utf8'),
      linkedUserStories: source.linkedUserStories, approvalStatus: source.approvalStatus,
      evidenceRef: source.evidenceRef ?? null,
    });
  }
  return { sources, findings };
}

function criterionInput(assessment, criterion) {
  if (Array.isArray(assessment?.criteria)) return assessment.criteria.find((entry) => entry.id === criterion) ?? null;
  return assessment?.criteria?.[criterion] ?? null;
}

function input(assessment, criterion, item) {
  const section = criterionInput(assessment, criterion);
  if (Array.isArray(section?.checks)) return section.checks.find((entry) => entry.id === item) ?? null;
  return section?.[item] ?? null;
}

export function scoreReadiness({ root, record, usText, usPath, usRepository = record?.userStoryRepository ?? record?.repo, assessment }) {
  const usId = record?.us;
  if (typeof usId !== 'string' || !/^US-[A-Za-z0-9-]+$/.test(usId)) {
    return { ok: false, findings: ['run-record needs a valid US id'], score: null };
  }
  const evidence = verifyEvidenceArtifacts(record, root);
  const { sources, findings } = sourcesFor(record, root, usId, usPath, usText, usRepository, evidence);
  findings.push(...evidence.findings);
  const normalized = {};
  const criteria = [];
  const criticalContradictions = [];
  const proposedEvidence = [];
  const itemFindings = [];
  const mandatoryBlockers = [];

  for (const criterion of READINESS_RUBRIC) {
    const checks = [];
    for (const [itemId, label] of criterion.items) {
      const answer = input(assessment, criterion.id, itemId);
      const status = answer?.status;
      const refs = Array.isArray(answer?.sources) ? answer.sources : [];
      const checkFindings = [];
      if (!STATUS_VALUES.has(status)) checkFindings.push('assessment item has an invalid status');
      if (status === 'not-applicable') {
        const approvalArtifact = evidence.artifacts.get(answer?.reviewEvidenceRef);
        const story = sources.get('user-story');
        const boundToStory = approvalArtifact?.subjects?.some((subject) => subject.path === story?.path
          && subject.sha256 === story?.sha256 && (subject.repository ?? record.repo) === story?.repository);
        if (!answer?.reason?.trim() || !answer?.reviewedBy?.trim() ||
          !evidence.validIds.has(answer?.reviewEvidenceRef) || approvalArtifact?.kind !== 'human-decision' || !boundToStory) {
          checkFindings.push('N/A needs a reason, reviewer and current human-decision evidence');
        }
      } else if (['complete', 'partial'].includes(status)) {
        if (!refs.length) checkFindings.push('complete/partial rating needs source evidence');
        for (const ref of refs) {
          const source = sources.get(ref?.id);
          if (!source) {
            checkFindings.push(`source ${ref?.id ?? '(missing)'} is not approved and linked to this US`);
            continue;
          }
          if (!safeAnchor(ref.anchor)) checkFindings.push(`source ${ref.id} needs a short sanitized section/criterion anchor`);
          else if (!source.content.includes(ref.anchor)) checkFindings.push(`source anchor was not found in ${source.path}`);
          if (ref.classification === 'proposal' || source.approvalStatus === 'proposed') {
            proposedEvidence.push(`${criterion.id}.${itemId}: ${ref.id} is proposed, not approved`);
            checkFindings.push(`source ${ref.id} is a proposal and cannot satisfy an approved requirement`);
          } else if (ref.classification !== 'fact') {
            checkFindings.push(`source ${ref.id} must be classified as fact or proposal`);
          }
          if (source.approvalStatus !== 'approved' && source.approvalStatus !== 'derived-from-user-story') {
            checkFindings.push(`source ${ref.id} is not approved`);
          }
        }
      }
      let value = status === 'complete' ? 1 : status === 'partial' ? 0.5 : 0;
      if (status === 'contradictory') criticalContradictions.push(`${criterion.id}.${itemId}`);
      if (checkFindings.length) value = 0;
      if (status === 'not-applicable' && !checkFindings.length) value = null;
      const normalizedAnswer = {
        id: itemId, label, status: STATUS_VALUES.has(status) ? status : 'missing',
        mandatory: MANDATORY.has(`${criterion.id}.${itemId}`),
        sources: refs.filter((ref) => ref && typeof ref.id === 'string').map((ref) => ({
          id: ref.id, anchor: safeAnchor(ref.anchor) ? ref.anchor : null, classification: ref.classification ?? null,
        })),
        value, findings: checkFindings,
        ...(status === 'not-applicable' ? { reason: answer?.reason ?? '', reviewedBy: answer?.reviewedBy ?? '', reviewEvidenceRef: answer?.reviewEvidenceRef ?? null } : {}),
      };
      checks.push(normalizedAnswer);
      itemFindings.push(...checkFindings.map((finding) => `${criterion.id}.${itemId}: ${finding}`));
      if (normalizedAnswer.mandatory && (status !== 'complete' || checkFindings.length)) {
        mandatoryBlockers.push(`${criterion.id}.${itemId}`);
      }
      normalized[criterion.id] ??= {};
      normalized[criterion.id][itemId] = normalizedAnswer;
    }
    const applicable = checks.filter((check) => check.value != null);
    const value = applicable.length ? applicable.reduce((sum, check) => sum + check.value, 0) / applicable.length : 0;
    criteria.push({
      id: criterion.id, label: criterion.label, weight: criterion.weight,
      value, contribution: criterion.weight * value, checks,
    });
    if (criterionInput(assessment, criterion.id) == null) findings.push(`criterion ${criterion.id} is missing its checklist`);
  }

  const score = criteria.reduce((sum, criterion) => sum + criterion.contribution, 0);
  const threshold = readinessBand(score);
  const allFindings = [...new Set([...findings, ...itemFindings, ...mandatoryBlockers.map((item) => `mandatory requirement is missing or unverified: ${item}`)])];
  const sourceFingerprint = hash(JSON.stringify({
    usId, usPath: pathFor(root, record, usPath, usRepository)?.rel ?? null,
    usRepository, usHash: sha256File(root, record, usPath, usRepository),
    sources: [...sources].map(([id, source]) => [id, source.repository, source.path, source.sha256, source.approvalStatus, source.evidenceRef]),
    assessment: normalized,
  }));
  const scoreResult = {
    status: findings.length || criticalContradictions.length || mandatoryBlockers.length ? 'blocked' : 'evaluated',
    score, threshold, sourceFingerprint, criteria, criticalContradictions, mandatoryBlockers, proposedEvidence,
    findings: allFindings,
  };
  return { ok: scoreResult.status === 'evaluated', findings: scoreResult.findings, score: scoreResult };
}

export function readinessBand(score) {
  if (score < 50) return 'blocked';
  if (score < 85) return 'refinement-required';
  return 'eligible-pending-approvals';
}

export function verifyReadinessScore({ root, record, usText, usPath, usRepository = record?.userStoryRepository ?? record?.repo }) {
  const stored = record?.readinessAssessment;
  if (!stored || typeof stored !== 'object') return { ok: false, findings: ['readiness assessment has not been evaluated'] };
  const checked = scoreReadiness({ root, record, usText, usPath, usRepository, assessment: stored });
  if (!checked.ok) return checked;
  if (stored.sourceFingerprint !== checked.score.sourceFingerprint || stored.score !== checked.score.score) {
    return { ok: false, findings: ['readiness assessment is stale; approved sources or answers changed'] };
  }
  if (stored.status !== 'evaluated') return { ok: false, findings: ['readiness assessment is not in evaluated status'] };
  return { ok: true, score: checked.score, findings: [] };
}

export function verifyStoryApproval({ root, record, usText, usPath, usRepository = record?.userStoryRepository ?? record?.repo }) {
  const evidence = verifyEvidenceArtifacts(record, root);
  const location = pathFor(root, record, usPath, usRepository);
  if (!location) return { ok: false, reason: 'user-story source path is invalid or outside its configured repository root' };
  let contents;
  try { contents = readFileSync(location.absolute, 'utf8'); } catch {
    return { ok: false, reason: 'user-story source is missing or unreadable' };
  }
  if (contents !== usText) return { ok: false, reason: 'user-story changed after it was loaded' };
  const digest = sha256File(root, record, usPath, usRepository);
  const approval = record?.humanApprovals?.readiness;
  const artifact = evidence.artifacts.get(approval?.evidenceRef);
  const readiness = /^-\s*Readiness:\s*(.+)$/mi.exec(usText)?.[1]?.trim().toLowerCase() ?? '';
  const bound = artifact?.subjects?.some((subject) => subject.path === location.rel
    && subject.sha256 === digest && (subject.repository ?? record.repo) === usRepository);
  const ok = /^approved(?:\s|$)/.test(readiness) && !/\bnot approved\b/.test(readiness)
    && approval?.status === 'go' && Boolean(approval.approvedBy?.trim())
    && evidence.validIds.has(approval.evidenceRef) && artifact?.kind === 'human-decision' && bound;
  return { ok, reason: ok ? null : 'user story is not human-approved with current evidence bound to its content', findings: evidence.findings };
}
