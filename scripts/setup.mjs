import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copilotAgents, devinPrompt, writeAll } from './lib/adapters.mjs';

const harness = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [target, flag, stack] = process.argv.slice(2);

if (!target || flag !== '--stack' || !['java', 'angular'].includes(stack)) {
  console.error('usage: setup.mjs <project-path> --stack java|angular');
  process.exit(2);
}
const root = resolve(target);
if (!existsSync(root)) { console.error(`not found: ${target}`); process.exit(1); }

const dir = join(root, '.harness');
mkdirSync(join(dir, 'runs'), { recursive: true });
writeFileSync(join(dir, 'install.json'), JSON.stringify({ harness, stack, linkedAt: new Date().toISOString() }, null, 2) + '\n');
writeFileSync(
  join(dir, 'gates.mjs'),
  `import { spawnSync } from 'node:child_process';\n` +
    `const r = spawnSync('node', ['${harness}/gates/run.mjs', '--stack', '${stack}'], { stdio: 'inherit' });\nprocess.exit(r.status ?? 1);\n`,
);
writeFileSync(join(dir, 'devin-start-prompt.md'), devinPrompt(harness, stack));
writeAll(root, copilotAgents(harness, stack));

console.log(`Linked ${target} (${stack}).`);
console.log('  gates:   node .harness/gates.mjs');
console.log('  copilot: .github/agents/*.agent.md (use --agent=lead)');
console.log('  devin:   .harness/devin-start-prompt.md');
