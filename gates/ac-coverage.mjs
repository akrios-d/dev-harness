import { join } from 'node:path';
import { walk, read } from './lib.mjs';

// Every AC id declared in the US must appear in at least one test file.
export function checkAcCoverage(root, usFile) {
  const acs = [...new Set(read(usFile).match(/\bAC-\d+\b/g) ?? [])];
  const tests = [
    ...walk(join(root, 'src'), ['.java', '.spec.ts', '.test.ts']),
  ].filter((f) => /Test|\.spec\.|\.test\./.test(f));
  const corpus = tests.map(read).join('\n');
  const missing = acs.filter((ac) => !corpus.includes(ac));
  return { name: 'ac-coverage', ok: acs.length > 0 && missing.length === 0, findings: missing.map((a) => `no test references ${a}`), total: acs.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const us = process.argv[2];
  if (!us) { console.error('usage: ac-coverage.mjs <path-to-US.md>'); process.exit(2); }
  const r = checkAcCoverage(process.cwd(), us);
  console.log(r.ok ? `PASS ac-coverage (${r.total} ACs)` : `FAIL\n${r.findings.join('\n')}`);
  process.exit(r.ok ? 0 : 1);
}
