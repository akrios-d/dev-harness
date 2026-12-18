import { mkdirSync, writeFileSync, existsSync, readFileSync, lstatSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copilotAgents, devinPrompt, installSkills, writeAll } from './lib/adapters.mjs';
import { parseSetupArgs } from './lib/setup-args.mjs';
import { installTelemetryHooks } from './lib/frontend-telemetry/agent-events.mjs';

const harness = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const parsed = parseSetupArgs(process.argv.slice(2));
if (!parsed) {
  console.error('usage: setup.mjs <project-path> --stack java|angular [--contracts repo|backend]');
  console.error('  --contracts backend  (recommended/default) backend owns openapi/ and docs/; Maven generates DTOs/client');
  console.error('  --contracts repo     alternative: contracts live in a separate repo');
  process.exit(2);
}
const { target, stack, contractsMode } = parsed;
const root = resolve(target);
if (!existsSync(root)) { console.error(`not found: ${target}`); process.exit(1); }

const ignoreFile = join(root, '.gitignore');
const ignoreStat = lstatSync(ignoreFile, { throwIfNoEntry: false });
if (ignoreStat?.isSymbolicLink()) {
  console.error('Refusing to overwrite a symlinked .gitignore; create a regular project-local ignore file first.');
  process.exit(1);
}
const ignores = ignoreStat ? readFileSync(ignoreFile, 'utf8') : '';
const privateIgnores = '# Harness: sensitive integrations stay local\nprivate/\napplication-private.yaml\n/.harness/*\n';
if (!ignores.endsWith(privateIgnores)) {
  writeFileSync(ignoreFile, ignores + (ignores && !ignores.endsWith('\n') ? '\n' : '') + privateIgnores);
}

const dir = join(root, '.harness');
const launcher = join(dir, 'harness.mjs');
if ([dir, launcher].some((path) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())) {
  console.error('Refusing to install through a symlinked harness path.');
  process.exit(1);
}
mkdirSync(join(dir, 'runs'), { recursive: true });
writeFileSync(join(dir, 'install.json'), JSON.stringify({ harness, stack, contractsMode, linkedAt: new Date().toISOString() }, null, 2) + '\n');
writeFileSync(launcher, readFileSync(join(harness, '.harness/harness.mjs')));
writeFileSync(
  join(dir, 'gates.mjs'),
  `import { spawnSync } from 'node:child_process';\n` +
    `const r = spawnSync('node', [${JSON.stringify(join(harness, 'gates/run.mjs'))}, '--stack', '${stack}', '--contracts-mode', '${contractsMode}', ...process.argv.slice(2)], { stdio: 'inherit' });\nprocess.exit(r.status ?? 1);\n`,
);
writeFileSync(join(dir, 'devin-start-prompt.md'), devinPrompt(harness, stack, contractsMode));
writeAll(root, copilotAgents(harness, stack, contractsMode));
installSkills(harness, root, stack);
installTelemetryHooks(root);

console.log(`Linked ${target} (${stack}, contracts: ${contractsMode}).`);
console.log('  gates:   node .harness/gates.mjs');
console.log('  logs:    node .harness/harness.mjs task-log');
console.log('  copilot: .github/agents/*.agent.md (use --agent=lead)');
console.log('  devin:   .harness/devin-start-prompt.md');
