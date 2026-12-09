import { existsSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, read } from './lib.mjs';

const realText = (value) => typeof value === 'string' && value.trim() && !/^<.*>$/.test(value.trim());
const noComments = (text) => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');

// Lexical presence check only: it proves test files exist, not that they are meaningful.
export function checkTestPresence(root, stack, { contractTest = false } = {}) {
  const findings = [];
  const covered = [];
  if (stack === 'angular') {
    for (const page of walk(join(root, 'src'), ['.ts']).filter((f) => /\.page\.ts$/.test(f) && !/[/\\](?:generated|api-client)[/\\]/i.test(f))) {
      const stem = page.replace(/\.page\.ts$/, '');
      const screen = relative(root, dirname(page));
      covered.push(screen);
      for (const kind of ['viewmodel', 'page']) {
        if (!existsSync(`${stem}.${kind}.spec.ts`)) findings.push(`${screen}: missing ${basename(stem)}.${kind}.spec.ts (one spec per screen for viewmodel and page, inside the screen folder)`);
      }
    }
  } else if (stack === 'java') {
    const main = join(root, 'src', 'main', 'java');
    const test = join(root, 'src', 'test', 'java');
    const testFiles = walk(test, ['.java']).map((f) => ({ file: f, code: noComments(read(f)) }));
    const modules = new Set();
    for (const f of walk(main, ['.java'])) {
      const dir = dirname(f);
      if (['application', 'web'].includes(basename(dir))) modules.add(dirname(dir));
    }
    for (const module of modules) {
      const rel = relative(main, module);
      covered.push(rel);
      const tests = (layer) => testFiles.filter((t) => t.file.startsWith(join(test, rel, layer) + '/') && /@Test\b/.test(t.code));
      if (existsSync(join(module, 'application')) && !tests('application').some((t) => /\bmock\s*\(|@Mock\b|MockitoExtension|class\s+\w*(?:Fake|Stub)\w*/.test(t.code))) {
        findings.push(`${rel}: application layer needs a unit test with mocked/faked ports under src/test/java/${rel}/application`);
      }
      if (existsSync(join(module, 'domain')) && !tests('domain').length) findings.push(`${rel}: domain package needs unit tests under src/test/java/${rel}/domain`);
      if (existsSync(join(module, 'web')) && !tests('web').some((t) => /\bMockMvc\b|WebMvcTest/.test(t.code))) {
        findings.push(`${rel}: web layer needs a MockMvc test under src/test/java/${rel}/web`);
      }
    }
    if (modules.size && !testFiles.some((t) => /ApplicationModules\s*\.\s*of\b/.test(t.code) && /\.verify\s*\(/.test(t.code))) {
      findings.push('Modulith verification test missing: ApplicationModules.of(...).verify()');
    }
    if (modules.size && contractTest && !testFiles.some((t) => /openapi/i.test(t.code) && /@Test\b/.test(t.code))) {
      findings.push('contract test against the OpenAPI spec missing (a test reading openapi/*.yaml and asserting the API conforms)');
    }
  }
  return { name: 'test-presence', ok: findings.length === 0, status: covered.length || findings.length ? (findings.length ? 'no-go' : 'go') : 'not-applicable', findings, covered };
}

export function checkTestingEvidence(record) {
  const entry = record?.testing;
  const findings = [];
  if (entry?.status !== 'go') findings.push('testing.status must be go');
  if (!realText(entry?.command)) findings.push('record testing.command (the test command actually executed)');
  if (!realText(entry?.result)) findings.push('record testing.result (pass/fail counts from that execution)');
  for (const key of ['happy', 'validation', 'error']) {
    if (!realText(entry?.coverage?.[key])) findings.push(`record testing.coverage.${key} (test names per user story, or "N/A: <reason>")`);
  }
  return { name: 'testing-evidence', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const stack = args[args.indexOf('--stack') + 1];
  if (!args.includes('--stack') || !['java', 'angular'].includes(stack)) {
    console.error('usage: test-presence.mjs --stack java|angular [--contract-test]');
    process.exit(2);
  }
  const r = checkTestPresence(process.cwd(), stack, { contractTest: args.includes('--contract-test') });
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} (${r.status})`);
  for (const finding of r.findings) console.error(finding);
  process.exit(r.ok ? 0 : 1);
}
