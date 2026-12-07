import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const text = (value) => typeof value === 'string' && value.trim().length > 0 && !/^<.*>$/.test(value.trim());
const evidence = (value) => Array.isArray(value) && value.length > 0 && value.every(text);

// Checks the required evidence record, not the truth of judgments or execution.
// Simplicity, scope relevance, assumptions and actual verification remain review duties.
export function checkCodingGuidelines(record, acIds = []) {
  const findings = [];
  const coding = record?.codingGuidelines;
  if (!Array.isArray(coding?.assumptions) || !coding.assumptions.every(text)) {
    findings.push('record assumptions explicitly (an empty list means none)');
  }
  if (!evidence(coding?.successCriteria)) findings.push('record verifiable success criteria');
  if (!text(coding?.scopeReview)) findings.push('record how changed files trace to the request and orphan cleanup');
  const checks = record?.checks;
  if (!Array.isArray(checks) || checks.length === 0 || !checks.every((c) =>
    text(c.command) && ['go', 'no-go', 'not-applicable'].includes(c.status) && text(c.evidence))) {
    findings.push('checks need command, status (go/no-go/not-applicable) and execution evidence or reason');
  } else if (checks.some((c) => c.status === 'no-go')) {
    findings.push('verification contains failing checks');
  }
  if (!Array.isArray(coding?.unverified) || !coding.unverified.every(text)) {
    findings.push('record unverified work/manual checks explicitly (empty list if none)');
  }
  const coverage = Object.values(record?.acCoverage ?? {});
  for (const id of acIds) {
    if (!record?.acCoverage?.[id]) findings.push(`missing AC coverage entry: ${id}`);
  }
  if (coverage.length === 0 || !coverage.every((c) =>
    c.status === 'go' && (evidence(c.tests) || text(c.noChangeReason)))) {
    findings.push('map every AC to tests, or an evidence-grounded no-change reason');
  }
  return { name: 'coding-guidelines-evidence', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: coding-guidelines.mjs <run-record.json>');
    process.exit(2);
  }
  const r = checkCodingGuidelines(JSON.parse(readFileSync(file, 'utf8')));
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}`);
  for (const finding of r.findings) console.error(finding);
  process.exit(r.ok ? 0 : 1);
}
