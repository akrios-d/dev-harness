import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The harness stays dependency-free: it never drives a browser. The project's own tooling (browser + pixel diff + axe)
// writes a report; this gate judges that report against explicit limits and the run-record carries the evidence.
export const DEFAULT_LIMITS = { maxDiffRatio: 0.02, maxAcceptedDiffRatio: 0.05, maxKnownDiffs: 5 };
// A run-record can tighten the limits but never loosen them beyond these ceilings.
export const CEILING_LIMITS = { maxDiffRatio: 0.05, maxAcceptedDiffRatio: 0.1, maxKnownDiffs: 10 };
const BLOCKING_AXE = ['critical', 'serious'];

const text = (value) => typeof value === 'string' && value.trim().length > 0 && !/^<.*>$/.test(value.trim());
const ratio = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

export function resolveLimits(requested = {}) {
  const limits = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    if (requested[key] === undefined) continue;
    if (typeof requested[key] !== 'number' || !Number.isFinite(requested[key]) || requested[key] < 0) throw new Error(`limit ${key} must be a non-negative number`);
    limits[key] = Math.min(requested[key], CEILING_LIMITS[key]);
  }
  return limits;
}

/**
 * report: { screens: [{ id, viewport, diffRatio, axe: { critical, serious, ... }, knownDiffs: [{ id, diffRatio, region }] }] }
 * accepted: human decisions from the run-record [{ id, screen, reason, acceptedBy, evidence }]
 * Returns status go | partial | no-go; partial only when every remaining difference is a human-accepted known diff within limits.
 */
export function evaluateVisualFidelity(report, { expectedScreens = [], accepted = [], limits: requested } = {}) {
  const findings = [];
  const partial = [];
  let limits;
  try { limits = resolveLimits(requested); } catch (error) { return { name: 'visual-fidelity', ok: false, status: 'no-go', findings: [error.message], partial }; }
  const screens = Array.isArray(report?.screens) ? report.screens : [];
  if (!screens.length) findings.push('report has no screens');
  for (const id of expectedScreens) {
    if (!screens.some((screen) => screen.id === id)) findings.push(`${id}: screen is missing from the report`);
  }
  for (const screen of screens) {
    const where = `${screen?.id ?? '(unnamed)'}${screen?.viewport ? ` @${screen.viewport}` : ''}`;
    if (!text(screen?.id) || !text(screen?.viewport)) { findings.push(`${where}: screen needs id and viewport`); continue; }
    if (!ratio(screen.diffRatio)) { findings.push(`${where}: diffRatio must be a number from 0 to 1`); continue; }
    for (const level of BLOCKING_AXE) {
      const count = screen.axe?.[level];
      if (!Number.isInteger(count) || count < 0) findings.push(`${where}: axe ${level} count is missing (accessibility was not measured)`);
      else if (count > 0) findings.push(`${where}: ${count} axe ${level} violation(s); never acceptable as partial`);
    }
    const known = Array.isArray(screen.knownDiffs) ? screen.knownDiffs : [];
    let acceptedRatio = 0;
    for (const diff of known) {
      const decision = accepted.find((a) => a?.id === diff?.id && a?.screen === screen.id);
      if (!text(diff?.id) || !ratio(diff?.diffRatio)) findings.push(`${where}: known diff needs id and diffRatio`);
      else if (!decision || !text(decision.reason) || !text(decision.acceptedBy) || !text(decision.evidence)) {
        findings.push(`${where}: known diff ${diff.id} lacks a recorded human acceptance (reason, acceptedBy, evidence)`);
      } else {
        acceptedRatio += diff.diffRatio;
        partial.push({ screen: screen.id, id: diff.id, diffRatio: diff.diffRatio, acceptedBy: decision.acceptedBy });
      }
    }
    if (known.length > limits.maxKnownDiffs) findings.push(`${where}: ${known.length} known diffs exceed the limit of ${limits.maxKnownDiffs}`);
    const unexplained = screen.diffRatio - acceptedRatio;
    if (unexplained > limits.maxDiffRatio) {
      findings.push(`${where}: unexplained diff ${unexplained.toFixed(4)} exceeds ${limits.maxDiffRatio}`);
    }
    if (known.length && screen.diffRatio > limits.maxAcceptedDiffRatio) {
      findings.push(`${where}: total diff ${screen.diffRatio} exceeds the accepted-diff limit ${limits.maxAcceptedDiffRatio}`);
    }
  }
  const status = findings.length ? 'no-go' : partial.length ? 'partial' : 'go';
  return { name: 'visual-fidelity', ok: status !== 'no-go', status, findings, partial, limits };
}

export function checkVisualFidelity(root, record, { expectedScreens = [] } = {}) {
  const entry = record?.visualFidelity;
  const fail = (finding) => ({ name: 'visual-fidelity', ok: false, status: 'no-go', findings: [finding], partial: [] });
  if (entry?.status === 'not-applicable') return { name: 'visual-fidelity', ok: true, status: 'not-applicable', findings: [], partial: [] };
  if (!text(entry?.report)) return fail('visualFidelity.report must point to the visual report written by the project tooling');
  const file = resolve(root, entry.report);
  const rel = relative(resolve(root), file);
  if (isAbsolute(entry.report) || rel.startsWith('..') || !existsSync(file) || lstatSync(file).isSymbolicLink()) {
    return fail('visualFidelity.report must be an existing, non-symlink file inside the repository');
  }
  let report;
  try { report = JSON.parse(readFileSync(file, 'utf8')); } catch { return fail('visual report is not valid JSON'); }
  return evaluateVisualFidelity(report, { expectedScreens: entry.screens ?? expectedScreens, accepted: entry.acceptedDiffs ?? [], limits: entry.limits });
}

export function checkVisualFidelityEvidence(record) {
  const entry = record?.visualFidelity;
  const findings = [];
  if (!['go', 'partial', 'not-applicable'].includes(entry?.status)) findings.push('visualFidelity.status must be go, partial or not-applicable');
  if (!text(entry?.evidence)) findings.push('record the visual-fidelity command and execution evidence');
  if (entry?.status === 'not-applicable') {
    if (!text(entry?.reason)) findings.push('visualFidelity not-applicable needs the reason (no UI or no approved reference); the reviewer must confirm it');
  } else {
    if (!text(entry?.reference)) findings.push('reference the approved change screenshot used as the layout reference');
    if (!text(entry?.report)) findings.push('reference the visual report (layout diff and axe results)');
    if (!Array.isArray(entry?.screens) || !entry.screens.length) findings.push('list the change screens (visualFidelity.screens) the report must cover');
  }
  if (entry?.status === 'partial') {
    const accepted = Array.isArray(entry.acceptedDiffs) ? entry.acceptedDiffs : [];
    if (!accepted.length) findings.push('partial needs acceptedDiffs recorded by a human');
    for (const diff of accepted) {
      if (!text(diff?.id) || !text(diff?.screen) || !text(diff?.reason) || !text(diff?.acceptedBy) || !text(diff?.evidence)) {
        findings.push('each accepted diff needs id, screen, reason, acceptedBy and evidence');
        break;
      }
    }
    if (!entry.limits || typeof entry.limits !== 'object') findings.push('partial needs the explicit limits it was judged against');
  }
  return { name: 'visual-fidelity-evidence', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [recordPath] = process.argv.slice(2);
  if (!recordPath) { console.error('usage: visual-fidelity.mjs <run-record.json>'); process.exit(2); }
  const r = checkVisualFidelity(process.cwd(), JSON.parse(readFileSync(recordPath, 'utf8')));
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} (${r.status})`);
  for (const finding of r.findings) console.error(finding);
  process.exit(r.ok ? 0 : 1);
}
