import { join } from 'node:path';
import { walk, read } from './lib.mjs';
import { loadChange } from '../scripts/lib/openspec.mjs';

// Every acceptance criterion of the OpenSpec change (scenario ref `<capability>/<requirement>/<scenario>`) must appear
// in at least one test file.
export function checkAcCoverage(root, acIds) {
  const acs = [...new Set(acIds)];
  const tests = [
    ...walk(join(root, 'src'), ['.java', '.spec.ts', '.test.ts']),
  ].filter((f) => /Test|\.spec\.|\.test\./.test(f));
  const corpus = tests.map(read).join('\n');
  const missing = acs.filter((ac) => !corpus.includes(ac));
  return { name: 'ac-coverage', ok: acs.length > 0 && missing.length === 0, findings: missing.map((a) => `no test references ${a}`), total: acs.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [openspec, change] = process.argv.slice(2);
  if (!openspec || !change) { console.error('usage: ac-coverage.mjs <openspec-dir> <change>'); process.exit(2); }
  const c = loadChange({ root: openspec, change });
  if (c.status !== 'active') { console.error(`FAIL: change ${change} is ${c.status}`); process.exit(1); }
  const r = checkAcCoverage(process.cwd(), c.acs.map((x) => x.id));
  console.log(r.ok ? `PASS ac-coverage (${r.total} ACs)` : `FAIL\n${r.findings.join('\n')}`);
  process.exit(r.ok ? 0 : 1);
}
