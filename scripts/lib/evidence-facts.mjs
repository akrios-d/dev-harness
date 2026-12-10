import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

const SHA256 = /^[a-f0-9]{64}$/;
const PRIVATE_PATH = /(^|\/)(?:private|node_modules|dist)(\/|$)/;

function safeCommand(value) {
  if (typeof value !== 'string' || value.length > 240 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('evidence command must be a short plain-text summary');
  }
  const command = value.trim();
  if (
    !command || /(?:https?:\/\/|www\.)/i.test(command) ||
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(command) ||
    /\b(?:password|passwd|secret|token|api[_-]?key|client[_-]?secret)\s*(?:[:=]|\s)/i.test(command) ||
    /\b\d{8,}\b/.test(command)
  ) throw new Error('evidence command must omit prompts, credentials, personal data and raw values');
  return command;
}

function inside(root, record, file, repository = null) {
  if (typeof file !== 'string' || !file || isAbsolute(file)) return null;
  const projectRoot = resolve(root);
  const repo = repository ?? record?.repo ?? null;
  const configured = repo && repo !== record?.repo ? record?.evidenceRoots?.[repo] : null;
  if (configured && (typeof configured !== 'string' || isAbsolute(configured))) return null;
  const base = configured ? resolve(projectRoot, configured) : projectRoot;
  const rel = file.replace(/\\/g, '/');
  if (rel.split('/').includes('..') || PRIVATE_PATH.test(rel)) return null;
  const absolute = resolve(base, file);
  try {
    const realBase = realpathSync(base);
    const realFile = realpathSync(absolute);
    const realRel = relative(realBase, realFile);
    if (!realRel || realRel === '..' || realRel.startsWith(`..${sep}`) || isAbsolute(realRel)) return null;
  } catch { return null; }
  return { absolute, rel, repository: repo };
}

function hashFile(root, record, path, repository = null) {
  const location = inside(root, record, path, repository);
  if (!location || !existsSync(location.absolute) || lstatSync(location.absolute).isSymbolicLink()) return null;
  const bytes = readFileSync(location.absolute);
  if (bytes.includes(0)) return null;
  return createHash('sha256').update(bytes).digest('hex');
}

export function evidenceArtifact({
  root, record = null, id, kind, path, repository = null, subjects, command = null, exitCode = null,
  capturedAt = new Date().toISOString(),
}) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(id)) throw new Error('evidence id must be a short identifier');
  if (!['command-log', 'human-decision', 'test', 'contract', 'review'].includes(kind)) throw new Error('unsupported evidence kind');
  if (!Array.isArray(subjects) || subjects.length === 0) throw new Error('evidence must name at least one validated subject file');
  const artifactLocation = inside(root, record, path, repository);
  const fileHash = hashFile(root, record, path, repository);
  if (!artifactLocation || !fileHash) throw new Error(`evidence artifact is missing, binary, private or outside the project: ${path}`);
  const boundSubjects = subjects.map((subject) => {
    const subjectPath = typeof subject === 'string' ? subject : subject?.path;
    const subjectRepository = typeof subject === 'string' ? repository : subject?.repository ?? repository;
    const subjectLocation = inside(root, record, subjectPath, subjectRepository);
    const subjectHash = hashFile(root, record, subjectPath, subjectRepository);
    if (!subjectHash || !subjectLocation) throw new Error(`evidence subject is missing, binary, private or outside the project: ${subjectPath}`);
    return {
      ...(subjectLocation.repository && subjectLocation.repository !== record?.repo ? { repository: subjectLocation.repository } : {}),
      path: subjectLocation.rel, sha256: subjectHash,
    };
  });
  const safeSummary = command == null ? null : safeCommand(command);
  if (kind === 'command-log' && (!safeSummary || exitCode !== 0)) throw new Error('command-log evidence needs a safe command summary and exitCode 0');
  return {
    id, kind,
    ...(artifactLocation.repository && artifactLocation.repository !== record?.repo ? { repository: artifactLocation.repository } : {}),
    path: artifactLocation.rel, sha256: fileHash,
    subjects: boundSubjects, capturedAt,
    ...(safeSummary ? { command: safeSummary } : {}),
    ...(exitCode != null ? { exitCode } : {}),
  };
}

function collectClaims(record) {
  const claims = [];
  const visit = (value, path) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((child, index) => visit(child, `${path}.${index}`));
      return;
    }
    if (value.status === 'go' && Object.hasOwn(value, 'evidence')) claims.push({ path, value });
    for (const [key, child] of Object.entries(value)) {
      if (key === 'executionTelemetry') continue;
      visit(child, path ? `${path}.${key}` : key);
    }
  };
  visit(record, '');
  return claims;
}

export function verifyEvidenceArtifacts(record, root) {
  const findings = [];
  const artifacts = new Map();
  const validIds = new Set();
  const artifactErrors = new Map();
  if (record?.evidenceArtifacts != null && !Array.isArray(record.evidenceArtifacts)) {
    findings.push('evidenceArtifacts must be a list');
  }
  for (const artifact of Array.isArray(record?.evidenceArtifacts) ? record.evidenceArtifacts : []) {
    if (!artifact || typeof artifact.id !== 'string' || artifacts.has(artifact.id)) {
      findings.push('evidenceArtifacts contains a missing or duplicate id');
      continue;
    }
    artifacts.set(artifact.id, artifact);
    if (!['command-log', 'human-decision', 'test', 'contract', 'review'].includes(artifact.kind)) {
      artifactErrors.set(artifact.id, 'unsupported kind');
      continue;
    }
    if (!SHA256.test(artifact.sha256 ?? '') || hashFile(root, record, artifact.path, artifact.repository) !== artifact.sha256) {
      artifactErrors.set(artifact.id, 'artifact is missing or changed');
      continue;
    }
    if (!Array.isArray(artifact.subjects) || artifact.subjects.length === 0) {
      artifactErrors.set(artifact.id, 'does not name validated subjects');
      continue;
    }
    const stale = artifact.subjects.find((subject) => (
      !SHA256.test(subject?.sha256 ?? '') || hashFile(root, record, subject.path, subject.repository) !== subject.sha256
    ));
    if (stale) {
      artifactErrors.set(artifact.id, `is stale because validated subject ${stale.path} changed`);
      continue;
    }
    if (artifact.kind === 'command-log' && (!artifact.command?.trim() || artifact.exitCode !== 0)) {
      artifactErrors.set(artifact.id, 'does not verify a successful command');
      continue;
    }
    validIds.add(artifact.id);
  }

  for (const claim of collectClaims(record)) {
    const id = claim.value.evidenceRef;
    if (typeof id !== 'string' || !id) {
      findings.push(`${claim.path} claims status go without an evidenceRef`);
      continue;
    }
    if (!validIds.has(id)) {
      findings.push(`${claim.path} references missing, stale or invalid evidence ${id}${artifactErrors.has(id) ? ` (${artifactErrors.get(id)})` : ''}`);
      continue;
    }
    const artifact = artifacts.get(id);
    if (claim.path === 'modelApproval' && artifact.kind !== 'human-decision') {
      findings.push('modelApproval must reference human-decision evidence');
    }
    if (claim.path === 'humanApprovals.dod' && artifact.kind !== 'human-decision') {
      findings.push('DoD must reference human-decision evidence');
    }
    if (claim.path === 'humanApprovals.readiness' && artifact.kind !== 'human-decision') {
      findings.push('readiness approval must reference human-decision evidence');
    }
  }

  const dod = record?.gates?.dod === 'go' ? record?.humanApprovals?.dod : null;
  if (record?.gates?.dod === 'go' && (
    dod?.status !== 'go' || !dod.approvedBy?.trim() || !dod.evidence?.trim() || !dod.evidenceRef
  )) findings.push('gates.dod cannot advance without an explicit human DoD approval and evidence reference');
  return { ok: findings.length === 0, findings, artifacts, validIds, artifactErrors };
}

export function verifyContractRelease(record, root, expectedVersion) {
  const evidence = verifyEvidenceArtifacts(record, root);
  const findings = [];
  const approval = record?.modelApproval;
  const sourcePath = approval?.sourcePath;
  const sourceRepository = approval?.sourceRepository ?? record?.repo;
  const sourceHash = hashFile(root, record, sourcePath, sourceRepository);
  if (approval?.status !== 'go' || !approval.approvedBy?.trim() || !approval.evidence?.trim() || !approval.evidenceRef) {
    findings.push('contract model has no recorded human approval');
  }
  if (!expectedVersion || approval?.approvedVersion !== expectedVersion) findings.push('model approval version does not match the user story contract version');
  if (!SHA256.test(approval?.revision ?? '') || sourceHash !== approval.revision) {
    findings.push('approved contract source is missing, changed or stale; reopen modeling');
  }
  const approvalArtifact = evidence.artifacts.get(approval?.evidenceRef);
  if (!evidence.validIds.has(approval?.evidenceRef) || approvalArtifact?.kind !== 'human-decision') {
    findings.push(`contract approval needs current human-decision evidence${evidence.artifactErrors.has(approval?.evidenceRef) ? ` (${evidence.artifactErrors.get(approval.evidenceRef)})` : ''}`);
  } else if (!approvalArtifact.subjects.some((subject) => (
    subject.path === sourcePath && subject.sha256 === approval.revision &&
    (subject.repository ?? record.repo) === sourceRepository
  ))) findings.push('human approval evidence is not bound to the approved contract source revision');

  const generated = record?.contractGeneration;
  if (generated?.status !== 'go' || generated.sourceRevision !== approval?.revision) {
    findings.push('Java DTOs and TypeScript client must be generated from the same approved contract revision');
  }
  for (const [label, ref] of [['Java DTO', generated?.javaArtifactRef], ['TypeScript client', generated?.typescriptArtifactRef]]) {
    const artifact = evidence.artifacts.get(ref);
    if (!evidence.validIds.has(ref) || artifact?.kind !== 'contract') {
      findings.push(`${label} generation artifact is missing or stale`);
      continue;
    }
    if (!artifact.subjects.some((subject) => (
      subject.path === sourcePath && subject.sha256 === approval?.revision &&
      (subject.repository ?? record.repo) === sourceRepository
    ))) findings.push(`${label} artifact is not tied to the approved contract revision`);
  }
  return { ok: findings.length === 0, findings: [...new Set(findings)], sourceRevision: sourceHash };
}

export function verifyReviewFindings(findings, evidence) {
  if (findings == null) return { ok: true, findings: [], humanDecisions: [] };
  if (!Array.isArray(findings)) return { ok: false, findings: ['reviewFindings must be a list'], humanDecisions: [] };
  const errors = [];
  const humanDecisions = [];
  for (const [index, finding] of findings.entries()) {
    const proof = finding?.proof;
    const kinds = proof && typeof proof === 'object' && !Array.isArray(proof) ? Object.keys(proof) : [];
    if (kinds.length !== 1 || !['test', 'command', 'gap'].includes(kinds[0]) || typeof proof[kinds[0]] !== 'string' || !proof[kinds[0]].trim()) {
      errors.push(`reviewFindings[${index}] needs exactly one non-empty test, command or gap proof`);
      continue;
    }
    if (kinds[0] === 'gap') {
      if (finding.humanDecisionRequired !== true || finding.status !== 'open') {
        errors.push(`reviewFindings[${index}] gap must remain open and require a human decision`);
      } else humanDecisions.push(finding.id ?? `reviewFindings[${index}]`);
      continue;
    }
    const id = finding.evidenceRef;
    if (!id || !evidence.validIds.has(id)) errors.push(`reviewFindings[${index}] proof needs current evidenceRef`);
    else if (kinds[0] === 'command' && evidence.artifacts.get(id)?.kind !== 'command-log') {
      errors.push(`reviewFindings[${index}] command proof must reference command-log evidence`);
    } else if (kinds[0] === 'test' && !['test', 'command-log'].includes(evidence.artifacts.get(id)?.kind)) {
      errors.push(`reviewFindings[${index}] test proof must reference test or command-log evidence`);
    }
    if (finding.status !== 'resolved') errors.push(`review finding ${finding.id ?? index} remains open`);
    if (finding.status === 'resolved' && !evidence.validIds.has(finding.resolutionEvidenceRef)) {
      errors.push(`resolved finding ${finding.id ?? index} needs current resolutionEvidenceRef`);
    }
  }
  return { ok: errors.length === 0, findings: errors, humanDecisions };
}
