import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { verifyEvidenceArtifacts } from './evidence-facts.mjs';
import { ensurePrivateDirectories, privateFile } from './private-store.mjs';
import { clientRuleDocs } from './client-rules.mjs';
import { WORK_ID, workId } from './openspec.mjs';

const PRIVATE = /(^|\/)(?:private|node_modules|dist)(\/|$)/;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

function sourceFile(root, record, source) {
  const repository = source.repository ?? record.repo;
  const configured = repository === record.repo ? null : record.evidenceRoots?.[repository];
  if (repository !== record.repo && (!configured || isAbsolute(configured))) throw new Error(`source root ${repository} is not explicitly configured`);
  const base = configured ? resolve(root, configured) : resolve(root);
  if (typeof source.path !== 'string' || isAbsolute(source.path) || source.path.split(/[\\/]/).includes('..') || PRIVATE.test(source.path)) {
    throw new Error(`source ${source.id} has an unsafe path`);
  }
  const file = resolve(base, source.path);
  let realBase; let realFile;
  try { realBase = realpathSync(base); realFile = realpathSync(file); } catch { throw new Error(`approved source is missing: ${source.path}`); }
  const relativePath = relative(realBase, realFile);
  if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${sep}`) || lstatSync(file).isSymbolicLink()) {
    throw new Error(`approved source escapes its configured root: ${source.path}`);
  }
  const bytes = readFileSync(file);
  if (bytes.includes(0)) throw new Error(`approved source is not text: ${source.path}`);
  const digest = hash(bytes);
  if (digest !== source.sha256) throw new Error(`approved source changed since it was recorded: ${source.path}`);
  const text = bytes.toString('utf8');
  for (const anchor of source.anchors ?? []) {
    if (typeof anchor !== 'string' || !anchor.trim() || !text.includes(anchor)) throw new Error(`approved source anchor is missing: ${source.path}`);
  }
  return { repository, path: source.path, sha256: digest };
}

export function prepareTaskContext({ root = process.cwd(), record, runId }) {
  if (!record || !WORK_ID.test(workId(record) ?? '') || !Array.isArray(record.contextSources)) throw new Error('run-record needs a change id and explicit contextSources');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(runId ?? '')) throw new Error('--run must be a short identifier');
  const evidence = verifyEvidenceArtifacts(record, root);
  if (!evidence.ok) throw new Error(`run-record evidence is stale or incomplete: ${evidence.findings.join('; ')}`);
  const sources = record.contextSources.map((source) => {
    if (source.approvalStatus !== 'approved' || !source.approvedBy?.trim() || !source.evidenceRef ||
      !Array.isArray((source.linkedChanges ?? source.linkedUserStories)) || !(source.linkedChanges ?? source.linkedUserStories).includes(workId(record))) {
      throw new Error(`context source ${source.id ?? '(missing)'} is not approved and linked to ${workId(record)}`);
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(source.id ?? '')) throw new Error('context source id must be a short identifier');
    const approval = evidence.artifacts.get(source.evidenceRef);
    if (!evidence.validIds.has(source.evidenceRef) || approval?.kind !== 'human-decision') {
      throw new Error(`context source ${source.id} lacks current human-decision evidence`);
    }
    const resolved = sourceFile(root, record, source);
    if (!approval.subjects.some((subject) => subject.path === resolved.path &&
      subject.sha256 === resolved.sha256 && (subject.repository ?? record.repo) === resolved.repository)) {
      throw new Error(`context approval is not bound to ${resolved.path}`);
    }
    if (source.anchors != null && (!Array.isArray(source.anchors) ||
      source.anchors.some((anchor) => typeof anchor !== 'string' || !anchor.trim()))) {
      throw new Error(`context source ${source.id} anchors must be a list of non-empty text`);
    }
    return { id: source.id, ...resolved, anchors: source.anchors ?? [], evidenceRef: source.evidenceRef };
  });
  if (!sources.length) throw new Error('no approved context sources are linked to this US');
  const clientRules = clientRuleDocs(root, record.repo);
  const manifest = [
    `# Approved context manifest: ${workId(record)}`,
    '',
    'This manifest contains references only. Source content is not copied into this repository.',
    '',
    ...sources.map((source) => [
      `## ${source.id}`,
      `- Repository: ${source.repository}`,
      `- Path: ${source.path}`,
      `- SHA-256: ${source.sha256}`,
      `- Verified source anchors: ${source.anchors.length || 'whole source'}`,
      `- Approval evidence reference: ${source.evidenceRef}`,
      '',
    ].join('\n')),
    ...(clientRules.length ? [
      '## Client rules',
      'Read these before writing or reviewing code. They outrank generic best practices, never security, privacy or backend ownership of business rules.',
      ...clientRules.map((doc) => `- ${doc.title}: ${doc.path} (applies-to: ${doc.appliesTo.join(', ')}; SHA-256: ${doc.sha256})`),
      '',
    ] : []),
  ].join('\n');
  const output = privateFile(root, `private/harness-context/${workId(record)}/${runId}.md`);
  const temp = `${output.file}.${process.pid}.tmp`;
  ensurePrivateDirectories(root, output.relativePath);
  mkdirSync(resolve(output.file, '..'), { recursive: true, mode: 0o700 });
  writeFileSync(temp, manifest, { flag: 'wx', mode: 0o600 });
  renameSync(temp, output.file);
  return { manifest: output.relativePath, sourceCount: sources.length, clientRuleCount: clientRules.length, runId, change: workId(record) };
}
