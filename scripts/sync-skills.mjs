import { cpSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Refreshes the curated skills from a source skills repo. Usage: node scripts/sync-skills.mjs <source-skills-dir>
const harness = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv[2];
const CURATED = [
  'coding-guidelines', 'conventional-commit', 'pull-request', 'pr-review',
  'git-conflict-resolver', 'security-guidelines', 'e2e-testing', 'requirements-doc', 'socket-pattern', 'ux-localisation', 'ui-ux-audit',
];

if (!source || !existsSync(source)) { console.error('usage: sync-skills.mjs <source-skills-dir>'); process.exit(2); }
for (const name of CURATED) {
  const from = join(resolve(source), name);
  if (!existsSync(from)) { console.error(`missing in source: ${name}`); process.exit(1); }
  const to = join(harness, 'skills', name);
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
  console.log(`synced ${name}`);
}
