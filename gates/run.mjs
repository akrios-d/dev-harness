import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { checkNoHandwrittenDtos } from './no-handwritten-dtos.mjs';
import { checkI18nParity } from './i18n-parity.mjs';
import { checkAcCoverage } from './ac-coverage.mjs';
import { loadChange } from '../scripts/lib/openspec.mjs';
import { checkSocketPattern } from './socket-pattern.mjs';
import { checkJavaSocketPattern } from './socket-pattern-java.mjs';
import { checkCodingGuidelines } from './coding-guidelines.mjs';
import { checkSecurityReview } from './security-review.mjs';
import { checkFrontendBusinessRules, checkFrontendBusinessRulesEvidence } from './frontend-business-rules.mjs';
import { checkVisualFidelity, checkVisualFidelityEvidence } from './visual-fidelity.mjs';
import { checkTestPresence, checkTestingEvidence } from './test-presence.mjs';
import { checkSeedMockSeparation } from './seed-mock-separation.mjs';
import { checkSpringConfigYaml, checkSpringConfigYamlEvidence } from './spring-config-yaml.mjs';
import { checkObservability, checkObservabilityEvidence } from './observability.mjs';
import { checkSensitiveData, checkSensitiveIntegrationsEvidence } from './sensitive-data.mjs';
import { checkConventionalCommit } from './conventional-commit.mjs';
import { MODES, detectMode, backendModePreflight, checkNoCommittedGeneratedJava } from './contracts-mode.mjs';
import { observeActivity } from '../scripts/lib/execution-activity.mjs';

const finish = observeActivity('gate', 'run');
process.once('exit', (code) => finish(code === 0 ? 'ok' : 'error'));

const args = process.argv.slice(2);
const stack = args[args.indexOf('--stack') + 1];
const changeIdx = args.indexOf('--change');
const changeName = changeIdx >= 0 ? args[changeIdx + 1] : undefined;
const osIdx = args.indexOf('--openspec');
const openspecDir = osIdx >= 0 ? args[osIdx + 1] : 'openspec';
const change = changeName ? loadChange({ root: openspecDir, change: changeName }) : null;
if (change && change.status !== 'active') { console.error(`--change ${changeName}: change is ${change.status}${change.errors?.length ? ` (${change.errors.join('; ')})` : ''}`); process.exit(2); }
const acIds = change ? change.acs.map((ac) => ac.id) : [];
const cmIdx = args.indexOf('--contracts-mode');
const root = process.cwd();
const explicitMode = cmIdx >= 0 ? args[cmIdx + 1] : undefined;
if (explicitMode && !MODES.includes(explicitMode)) { console.error(`--contracts-mode must be one of: ${MODES.join(', ')}`); process.exit(2); }
const mode = ['java', 'angular'].includes(stack) ? detectMode(stack, root, explicitMode) : 'repo';
const results = [];

function cmd(name, command, argv) {
  const finishCommand = observeActivity('gate', name);
  const r = spawnSync(command, argv, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  finishCommand(r.status === 0 ? 'ok' : 'error');
  results.push({ name, ok: r.status === 0 });
}

function preflight(msg, ok) {
  if (ok) return;
  console.error(`FAIL preflight: ${msg}`);
  process.exit(1);
}

if (mode === 'backend') {
  for (const p of backendModePreflight(stack, root)) preflight(p, false);
  if (stack === 'angular') preflight('node_modules missing. Run: npm run generate:contracts && npm install', existsSync(join(root, 'node_modules')));
} else if (stack === 'java') {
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
  results.push(checkSpringConfigYaml(root));
  cmd('mvn verify', './mvnw', ['-B', 'verify']);
  results.push(checkNoCommittedGeneratedJava(root));
  results.push(checkJavaSocketPattern(root));
  results.push(checkSeedMockSeparation(root));
} else if (stack === 'angular') {
  if (mode === 'backend') {
    cmd('generate contracts', 'npm', ['run', 'generate:contracts']);
    preflight('@team/contracts is not linked or its backend target/ was cleaned. Run: npm install (after npm run generate:contracts)', existsSync(join(root, 'node_modules', '@team', 'contracts')));
  }
  cmd('lint', 'npm', ['run', 'lint', '--if-present']);
  cmd('test', 'npm', ['test', '--', '--watch=false']);
  cmd('build', 'npm', ['run', 'build']);
  results.push(checkNoHandwrittenDtos(root));
  results.push(checkI18nParity(root));
  results.push(checkSocketPattern(root));
  results.push(checkFrontendBusinessRules(root));
} else {
  console.error('usage: run.mjs --stack java|angular [--contracts-mode repo|backend] [--change <name> [--openspec <dir>]]');
  process.exit(2);
}

if (change) results.push(checkAcCoverage(root, acIds));
results.push(checkTestPresence(root, stack, { contractTest: stack === 'java' && mode === 'backend' }));
results.push(checkObservability(root, stack));
results.push(checkSensitiveData(root));
const recordIdx = args.indexOf('--record');
if (recordIdx >= 0) results.push(checkSensitiveIntegrationsEvidence(JSON.parse(readFileSync(args[recordIdx + 1], 'utf8'))));
else console.log('PENDING sensitive-integrations-evidence: pass --record <run-record.json> before Ready for Review');
if (recordIdx >= 0) results.push(checkObservabilityEvidence(JSON.parse(readFileSync(args[recordIdx + 1], 'utf8'))));
else console.log('PENDING observability-evidence: pass --record <run-record.json> before Ready for Review');
if (recordIdx >= 0) results.push(checkCodingGuidelines(JSON.parse(readFileSync(args[recordIdx + 1], 'utf8')),
  acIds));
else console.log('PENDING coding-guidelines-evidence: pass --record <run-record.json> before Ready for Review');
if (recordIdx >= 0) results.push(checkTestingEvidence(JSON.parse(readFileSync(args[recordIdx + 1], 'utf8'))));
else console.log('PENDING testing-evidence: pass --record <run-record.json> before Ready for Review');
if (stack === 'java') {
  if (recordIdx >= 0) results.push(checkSecurityReview(JSON.parse(readFileSync(args[recordIdx + 1], 'utf8'))));
  else console.log('PENDING security-review-evidence: pass --record <run-record.json> before Ready for Review');
  if (recordIdx >= 0) results.push(checkSpringConfigYamlEvidence(JSON.parse(readFileSync(args[recordIdx + 1], 'utf8'))));
  else console.log('PENDING spring-config-yaml-evidence: pass --record <run-record.json> before Ready for Review');
}
if (stack === 'angular') {
  if (recordIdx >= 0) results.push(checkFrontendBusinessRulesEvidence(JSON.parse(readFileSync(args[recordIdx + 1], 'utf8'))));
  else console.log('PENDING frontend-business-rules-evidence: pass --record <run-record.json> before Ready for Review');
  if (recordIdx >= 0) {
    const record = JSON.parse(readFileSync(args[recordIdx + 1], 'utf8'));
    results.push(checkVisualFidelityEvidence(record));
    results.push(checkVisualFidelity(root, record));
  } else console.log('PENDING visual-fidelity: pass --record <run-record.json> (with visualFidelity.report) before Ready for Review');
}
const messageIdx = args.indexOf('--message-file');
if (messageIdx >= 0) results.push(checkConventionalCommit(readFileSync(args[messageIdx + 1], 'utf8')));

for (const r of results) {
  console.log(`${r.status === 'not-applicable' ? 'NOT-APPLICABLE' : r.ok ? 'PASS' : 'FAIL'} ${r.name}`);
  for (const finding of r.findings ?? []) console.error(finding);
  for (const warning of r.notChecked ?? []) console.log(`NOT-CHECKED ${warning}`);
  for (const file of r.notApplicable ?? []) console.log(`NOT-APPLICABLE ${r.name}: ${file} (${r.name === 'socket-pattern' ? 'non-screen component' : 'no business boundary'})`);
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
