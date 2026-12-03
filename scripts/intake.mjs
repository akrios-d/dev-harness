import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildContext, convertStory } from './lib/intake.mjs';

// Usage: node intake.mjs --specs <dir> --stories <dir> --out <contracts-dir> [--decisions <file.json>]
// decisions.json: { "approved": ["US-001"], "resolved": { "AMB-F-001": "decision or ASSUMPTION: ..." } }
const args = process.argv.slice(2);
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const specs = opt('--specs');
const stories = opt('--stories');
const out = opt('--out');
if (!specs || !stories || !out) {
  console.error('usage: intake.mjs --specs <dir> --stories <dir> --out <contracts-dir> [--decisions <file.json>]');
  process.exit(2);
}

const must = ['manifest.yaml', 'functional/capabilities.yaml', 'functional/business-rules.yaml', 'functional/behaviours.yaml', 'analysis/ambiguities.yaml'];
const missing = must.filter((f) => !existsSync(join(specs, f)));
if (missing.length) { console.error(`FAIL: specs package is missing: ${missing.join(', ')}`); process.exit(1); }

const r = (f) => readFileSync(join(specs, f), 'utf8');
const decisions = opt('--decisions') ? JSON.parse(readFileSync(resolve(opt('--decisions')), 'utf8')) : {};
const ctx = buildContext({
  capsYaml: r('functional/capabilities.yaml'),
  rulesYaml: r('functional/business-rules.yaml'),
  behavioursYaml: r('functional/behaviours.yaml'),
  ambiguitiesYamls: [r('analysis/ambiguities.yaml')],
  decisions,
});

const files = readdirSync(stories).filter((f) => /^US-.*\.md$/.test(f)).sort();
const results = files.map((f) => convertStory({ file: f, text: readFileSync(join(stories, f), 'utf8') }, ctx));

const dest = join(resolve(out), 'functional');
mkdirSync(dest, { recursive: true });
for (const x of results) if (x.md) writeFileSync(join(dest, `${x.id}.md`), x.md);

const report = results.map((x) => `${x.ready ? 'READY  ' : x.ok ? 'BLOCKED' : 'INVALID'} ${x.id ?? x.file}${[...x.issues, ...x.blockers].map((m) => `\n    - ${m}`).join('')}`);
const summary = `specs status: ${ctx.specStatus || 'unknown'} | stories: ${results.length} | ready: ${results.filter((x) => x.ready).length}`;
writeFileSync(join(dest, 'INTAKE-REPORT.md'), `# Intake report\n\n${summary}\n\n\`\`\`\n${report.join('\n')}\n\`\`\`\n`);
console.log(`${summary}\n${report.join('\n')}`);
process.exit(results.some((x) => !x.ok) ? 1 : 0);
