import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function checkConventionalCommit(message) {
  const findings = [];
  const lines = message.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const subject = lines[0] ?? '';
  const match = subject.match(/^([a-z][a-z0-9-]*)(?:\(([^()\r\n]+)\))?!?: (.+)$/);
  if (!match) findings.push('subject must be type(scope)?: description (optional ! for breaking changes)');
  else {
    if (match[3].trim() !== match[3] || !match[3].trim()) findings.push('description must be non-empty without surrounding whitespace');
    if (match[3].endsWith('.')) findings.push('description must not end with a period');
  }
  if (lines.length > 1 && lines[1] !== '') findings.push('separate body/footers from subject with a blank line');
  return { name: 'conventional-commit', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: conventional-commit.mjs <message-file> (commit message or PR title; no network or commit)');
    process.exit(2);
  }
  const r = checkConventionalCommit(readFileSync(file, 'utf8'));
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}`);
  for (const finding of r.findings) console.error(finding);
  process.exit(r.ok ? 0 : 1);
}
