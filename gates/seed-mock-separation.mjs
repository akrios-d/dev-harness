import { basename, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, read } from './lib.mjs';

const SEED_MOCK = /^(?:Demo|Mock|Fake|InMemory)\w*$|^\w*(?:Seed|Seeder)$/;
const HOME = /[/\\]infrastructure[/\\](?:seed|mock)[/\\]/;

// Lexical, name-based check: it cannot see seed data hidden in classes with other names.
export function checkSeedMockSeparation(root) {
  const findings = [];
  for (const file of walk(root, ['.java'])) {
    if (!/[/\\]src[/\\]main[/\\]java[/\\]/.test(file)) continue;
    const name = basename(file, '.java');
    const label = relative(root, file);
    const inHome = HOME.test(file);
    if (SEED_MOCK.test(name) && !inHome) {
      findings.push(`${label}: seed/demo/mock classes belong in <module>/infrastructure/seed or <module>/infrastructure/mock, separate from real adapters`);
    } else if (inHome && !/@Profile\s*\(/.test(read(file).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ''))) {
      findings.push(`${label}: seed/mock classes must be activated by an explicit @Profile (configured in YAML), never always-on`);
    }
  }
  return { name: 'seed-mock-separation', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = checkSeedMockSeparation(process.cwd());
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}`);
  for (const finding of r.findings) console.error(finding);
  process.exit(r.ok ? 0 : 1);
}
