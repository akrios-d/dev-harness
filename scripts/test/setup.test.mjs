import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, rmSync, readFileSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSetupArgs } from '../lib/setup-args.mjs';
import { copilotAgents, devinPrompt, installSkills } from '../lib/adapters.mjs';
import { moduleNames, buildIndex } from '../../examples/two-repo/backend/contracts-ts/generate.mjs';

test('setup args: contracts mode defaults to backend and is validated', () => {
  assert.deepEqual(parseSetupArgs(['p', '--stack', 'java']), { target: 'p', stack: 'java', contractsMode: 'backend' });
  assert.equal(parseSetupArgs(['p', '--stack', 'angular', '--contracts', 'repo']).contractsMode, 'repo');
  assert.equal(parseSetupArgs(['p', '--stack', 'angular', '--contracts', 'backend']).contractsMode, 'backend');
  assert.equal(parseSetupArgs(['p', '--stack', 'java', '--contracts', 'x']), null);
  assert.equal(parseSetupArgs(['p', '--stack', 'ruby']), null);
});

test('adapters mention the backend-owned contract only in backend mode', () => {
  const agents = copilotAgents('/h', 'java', 'backend');
  assert.match(agents['.github/agents/analyst.agent.md'], /backend repo \(openapi\/ and docs\/\)/);
  assert.match(agents['.github/agents/designer.agent.md'], /interface-change proposal for backend modeling/);
  assert.match(agents['.github/agents/designer.agent.md'], /core\/briefs\/designer\.md/);
  assert.match(copilotAgents('/h', 'java', 'repo')['.github/agents/analyst.agent.md'], /contracts repo/);
  assert.match(copilotAgents('/h', 'java')['.github/agents/analyst.agent.md'], /backend repo/);
  assert.match(devinPrompt('/h', 'angular', 'backend'), /backend-owned/);
  assert.match(devinPrompt('/h', 'angular', 'repo'), /Pin to the approved contract version/);
  assert.match(devinPrompt('/h', 'angular'), /backend-owned/);
});

test('both adapters and layouts mandate backend business ownership and Angular evidence/reviewer duties', () => {
  for (const mode of ['repo', 'backend']) {
    for (const stack of ['java', 'angular']) {
      const prompts = [devinPrompt('/h', stack, mode), ...Object.values(copilotAgents('/h', stack, mode))];
      for (const prompt of prompts) {
        assert.match(prompt, /docs\/governed-workflow\.md/);
        assert.match(prompt, /scripts\/readiness-score\.mjs evaluate/);
        assert.match(prompt, /scripts\/change-guard\.mjs snapshot/);
        assert.match(prompt, /scripts\/next\.mjs/);
        assert.match(prompt, /never revert automatically/);
        assert.match(prompt, /Business rules ALWAYS belong in the backend/);
        assert.match(prompt, /human-approved OpenAPI contract/);
        assert.match(prompt, /gates.mjs --record/);
        assert.match(prompt, /OBSERVABILITY is mandatory/);
        assert.match(prompt, /observability status\/evidence\/signals\/privacy/);
        assert.match(prompt, /Mandatory sensitive-integrations/);
        assert.match(prompt, /sensitiveIntegrations status\/evidence/);
        if (stack === 'angular') {
          assert.match(prompt, /frontend-business-rules/);
          assert.match(prompt, /independent \.review ownership evidence/);
        } else {
          assert.match(prompt, /ALWAYS uses application.yaml and application-<profile>.yaml/);
          assert.match(prompt, /spring-config-yaml/);
          assert.match(prompt, /springConfigYaml status\/evidence/);
        }
      }
    }
  }
});

test('contracts-ts generator names modules from OpenAPI files and builds the index', () => {
  assert.deepEqual(moduleNames(['b.yaml', 'a.yml', 'notes.md']), ['a', 'b']);
  assert.equal(buildIndex(['orders', 'my-mod']), "export * as orders from './orders';\nexport * as my_mod from './my-mod';\n");
});

test('setup delivers all three mandatory skills to both stacks', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'skills-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const harness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  for (const stack of ['java', 'angular']) {
    const target = join(root, stack);
    const names = installSkills(harness, target, stack);
    assert.deepEqual(names, ['coding-guidelines', 'client-rules', 'conventional-commit', 'contract-flow', ...(stack === 'java' ? ['backend-security-review'] : [])]);
    assert.ok(existsSync(join(target, '.github/skills/client-rules/references/README.md')));
    for (const prompt of [devinPrompt(harness, stack), ...Object.values(copilotAgents(harness, stack))]) assert.match(prompt, /client-rules\/SKILL\.md/);
    assert.equal(/ds-lookup\.mjs/.test(devinPrompt(harness, stack)), stack === 'angular');
    assert.equal(/visual-fidelity/.test(devinPrompt(harness, stack)), stack === 'angular');
    assert.equal(existsSync(join(target, '.github/skills/backend-security-review/SKILL.md')), stack === 'java');
    assert.equal(/backend-security-review/.test(devinPrompt(harness, stack)), stack === 'java');
    assert.equal(/backend-security-review/.test(copilotAgents(harness, stack)['.github/agents/reviewer.agent.md']), stack === 'java');
    assert.match(devinPrompt(harness, stack), /contract-flow/);
    assert.match(devinPrompt(harness, stack), /contractFlow/);
    for (const name of names) assert.ok(existsSync(join(target, '.github/skills', name, 'SKILL.md')));
    assert.match(devinPrompt(harness, stack), /Mandatory for implementation/);
    assert.match(copilotAgents(harness, stack)['.github/agents/reviewer.agent.md'], /conventional-commit/);
  }
});

test('setup CLI persists contracts mode and installs skills with forwarding gates launcher', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'setup-cli-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const harness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  execFileSync(process.execPath, [join(harness, 'scripts/setup.mjs'), root, '--stack', 'angular', '--contracts', 'backend']);
  assert.equal(JSON.parse(readFileSync(join(root, '.harness/install.json'))).contractsMode, 'backend');
  assert.match(readFileSync(join(root, '.harness/gates.mjs'), 'utf8'), /process\.argv\.slice\(2\)/);
  assert.ok(existsSync(join(root, '.github/skills/contract-flow/README-frontend.md')));
  assert.match(readFileSync(join(root, '.github/agents/frontend.agent.md'), 'utf8'), /Every Angular screen/);
  const ignores = readFileSync(join(root, '.gitignore'), 'utf8');
  assert.match(ignores, /^private\/$/m);
  assert.match(ignores, /^application-private\.yaml$/m);
});

test('setup preserves existing ignores, is repeatable and protects private configuration on both stacks', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'setup-private-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const harness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  for (const stack of ['java', 'angular']) {
    const target = join(root, stack);
    mkdirSync(target);
    execFileSync('git', ['init', '-q', target]);
    writeFileSync(join(target, '.gitignore'), 'custom-build/\n!private/\n!application-private.yaml');
    const setup = () => execFileSync(process.execPath, [join(harness, 'scripts/setup.mjs'), target, '--stack', stack]);
    setup();
    const first = readFileSync(join(target, '.gitignore'), 'utf8');
    setup();
    assert.equal(readFileSync(join(target, '.gitignore'), 'utf8'), first);
    assert.match(first, /^custom-build\/$/m);
    for (const file of ['private/denylist.txt', 'private/application-private.yaml', 'src/main/resources/application-private.yaml']) {
      execFileSync('git', ['-C', target, 'check-ignore', '-q', '--', file]);
    }
    assert.equal(existsSync(join(target, 'private')), false, 'setup must not seed private integration details');
  }
});

test('setup never writes through a symlinked project ignore file', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'setup-ignore-link-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const original = join(root, 'original-ignore');
  writeFileSync(original, 'untouched\n');
  const harness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  for (const [name, destination] of [['existing', original], ['dangling', join(root, 'missing-ignore')]]) {
    const target = join(root, name);
    mkdirSync(target);
    symlinkSync(destination, join(target, '.gitignore'));
    const result = spawnSync(process.execPath, [join(harness, 'scripts/setup.mjs'), target, '--stack', 'java'], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /symlinked .gitignore/);
  }
  assert.equal(readFileSync(original, 'utf8'), 'untouched\n');
  assert.equal(existsSync(join(root, 'missing-ignore')), false);
});
