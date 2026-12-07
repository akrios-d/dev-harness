import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copilotAgents, devinPrompt, installSkills, writeAll } from './lib/adapters.mjs';
import { parseSetupArgs } from './lib/setup-args.mjs';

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

const dir = join(root, '.harness');
mkdirSync(join(dir, 'runs'), { recursive: true });
writeFileSync(join(dir, 'install.json'), JSON.stringify({ harness, stack, contractsMode, linkedAt: new Date().toISOString() }, null, 2) + '\n');
writeFileSync(
  join(dir, 'gates.mjs'),
  `import { spawnSync } from 'node:child_process';\n` +
    `const r = spawnSync('node', [${JSON.stringify(join(harness, 'gates/run.mjs'))}, '--stack', '${stack}', '--contracts-mode', '${contractsMode}', ...process.argv.slice(2)], { stdio: 'inherit' });\nprocess.exit(r.status ?? 1);\n`,
);
writeFileSync(join(dir, 'devin-start-prompt.md'), devinPrompt(harness, stack, contractsMode));
writeAll(root, copilotAgents(harness, stack, contractsMode));
installSkills(harness, root, stack);

console.log(`Linked ${target} (${stack}, contracts: ${contractsMode}).`);
console.log('  gates:   node .harness/gates.mjs');
console.log('  copilot: .github/agents/*.agent.md (use --agent=lead)');
console.log('  devin:   .harness/devin-start-prompt.md');
