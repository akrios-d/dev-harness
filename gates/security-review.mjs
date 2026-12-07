import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const text = (value) => typeof value === 'string' && value.trim().length > 0 && !/^<.*>$/.test(value.trim());
const LEVELS = ['Critical', 'High', 'Medium', 'Low', 'Info'];
const CONFIDENCE = ['Confirmed', 'Likely', 'Needs verification'];
const VERDICTS = ['BLOCK MERGE', 'FIX BEFORE MERGE', 'APPROVE WITH NOTES', 'APPROVE'];
const MODES = ['diff', 'full'];
const INTRODUCED = ['Yes', 'No, already existed', 'Not applicable (full mode)'];

// Applies the skill's mechanical verdict rule; pre-existing findings in diff mode do not count.
export function securityVerdict(findings, mode) {
  const counted = findings.filter((f) => !(mode === 'diff' && f.introducedByChange === 'No, already existed'));
  const severe = counted.filter((f) => ['Critical', 'High'].includes(f.criticality));
  if (severe.some((f) => f.confidence !== 'Needs verification')) return 'BLOCK MERGE';
  if (severe.length > 0 || counted.some((f) => f.criticality === 'Medium')) return 'FIX BEFORE MERGE';
  return counted.length > 0 ? 'APPROVE WITH NOTES' : 'APPROVE';
}

// Checks the recorded report summary, not that the review was actually performed or approved.
// Reviewers verify the report against the code; humans approve any remaining risk.
export function checkSecurityReview(record) {
  const findings = [];
  const sec = record?.securityReview;
  if (!sec || typeof sec !== 'object') {
    return { name: 'security-review-evidence', ok: false, findings: ['record securityReview evidence (backend-security-review report summary)'] };
  }
  if (!MODES.includes(sec.mode)) findings.push('securityReview.mode must be diff or full');
  if (!text(sec.scope)) findings.push('record the review scope (base...head and file count, or folders reviewed)');
  if (!text(sec.stack)) findings.push('record the reviewed stack');
  if (!text(sec.report)) findings.push('record the report location or reference');
  const list = Array.isArray(sec.findings) ? sec.findings : null;
  if (!list) findings.push('record findings explicitly (an empty list means none found)');
  else {
    list.forEach((f, i) => {
      if (!f || typeof f !== 'object') { findings.push(`finding #${i + 1}: must be an object`); return; }
      const label = f?.id ?? `#${i + 1}`;
      if (!text(f?.id) || !/^SEC-\d{3,}$/.test(f.id)) findings.push(`finding ${label}: id must look like SEC-001`);
      if (!LEVELS.includes(f?.criticality)) findings.push(`finding ${label}: criticality must be one of ${LEVELS.join('/')}`);
      if (!CONFIDENCE.includes(f?.confidence)) findings.push(`finding ${label}: confidence must be one of ${CONFIDENCE.join('/')}`);
      if (!text(f?.location) || !/:\d+/.test(f.location)) findings.push(`finding ${label}: location needs file path and line`);
      if (!INTRODUCED.includes(f?.introducedByChange)) findings.push(`finding ${label}: introducedByChange must be one of ${INTRODUCED.join(' | ')}`);
      if (!text(f?.fix)) findings.push(`finding ${label}: record the fix action`);
    });
    if (new Set(list.map((f) => f?.id)).size !== list.length) findings.push('finding ids must be unique');
  }
  const counts = sec.counts;
  if (!counts || !LEVELS.every((l) => Number.isInteger(counts[l.toLowerCase()]) && counts[l.toLowerCase()] >= 0)) {
    findings.push('record counts (critical/high/medium/low/info) as non-negative integers');
  } else if (list && LEVELS.some((l) => counts[l.toLowerCase()] !== list.filter((f) => f?.criticality === l).length)) {
    findings.push('counts do not match the recorded findings');
  }
  if (!VERDICTS.includes(sec.verdict)) findings.push(`verdict must be one of ${VERDICTS.join(' | ')}`);
  else if (list && list.every((f) => f && typeof f === 'object') && MODES.includes(sec.mode)) {
    const expected = securityVerdict(list, sec.mode);
    if (sec.verdict !== expected) findings.push(`verdict ${sec.verdict} does not follow the verdict rule (expected ${expected})`);
    else if (['BLOCK MERGE', 'FIX BEFORE MERGE'].includes(sec.verdict)) findings.push(`security verdict ${sec.verdict} blocks review/delivery until findings are fixed and re-reviewed`);
  }
  for (const key of ['checkedWithNoFindings', 'notChecked']) {
    if (!Array.isArray(sec[key]) || !sec[key].every(text)) findings.push(`record ${key} explicitly (an empty list means none)`);
  }
  return { name: 'security-review-evidence', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: security-review.mjs <run-record.json>');
    process.exit(2);
  }
  const r = checkSecurityReview(JSON.parse(readFileSync(file, 'utf8')));
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}`);
  for (const finding of r.findings) console.error(finding);
  process.exit(r.ok ? 0 : 1);
}
