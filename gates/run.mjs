import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { checkNoHandwrittenDtos } from './no-handwritten-dtos.mjs';
import { checkI18nParity } from './i18n-parity.mjs';
import { checkAcCoverage } from './ac-coverage.mjs';

const args = process.argv.slice(2);
const stack = args[args.indexOf('--stack') + 1];
const usIdx = args.indexOf('--us');
const usFile = usIdx >= 0 ? args[usIdx + 1] : undefined;
const root = process.cwd();
const results = [];

function cmd(name, command, argv) {
  const r = spawnSync(command, argv, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  results.push({ name, ok: r.status === 0 });
}

function preflight(msg, ok) {
  if (ok) return;
  console.error(`FAIL preflight: ${msg}`);
  process.exit(1);
}

if (stack === 'java') {
  const pom = existsSync(join(root, 'pom.xml')) ? readFileSync(join(root, 'pom.xml'), 'utf8') : '';
  const m = pom.match(/<groupId>([^<]+)<\/groupId>\s*<artifactId>(contracts-dto)<\/artifactId>/);
  if (m) {
    const dir = join(homedir(), '.m2', 'repository', ...m[1].split('.'), m[2]);
    preflight(`contracts DTO jar (${m[1]}:${m[2]}) not found in ~/.m2. Run in the contracts repo: ./mvnw -B install`, existsSync(dir));
  }
} else if (stack === 'angular') {
  preflight('node_modules missing. Run: npm install (generate the contract types first: in the contracts repo, npm install && npm run generate:ts)', existsSync(join(root, 'node_modules')));
  preflight('@team/contracts not installed. In the contracts repo run: npm install && npm run generate:ts, then npm install here', existsSync(join(root, 'node_modules', '@team', 'contracts')));
}

if (stack === 'java') {
  cmd('mvn verify', './mvnw', ['-B', 'verify']);
} else if (stack === 'angular') {
  cmd('lint', 'npm', ['run', 'lint', '--if-present']);
  cmd('test', 'npm', ['test', '--', '--watch=false']);
  cmd('build', 'npm', ['run', 'build']);
  results.push(checkNoHandwrittenDtos(root));
  results.push(checkI18nParity(root));
} else {
  console.error('usage: run.mjs --stack java|angular');
  process.exit(2);
}

if (usFile) results.push(checkAcCoverage(root, usFile));

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
