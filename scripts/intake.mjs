import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { CHANGE_ID, verifyBaseline, assertNoSymlinkDirs, lexists, loadChange, renderReport, verifyArchive } from './lib/openspec.mjs';
import { convertLegacyToOpenspec } from './lib/openspec-legacy.mjs';
import { buildContext } from './lib/intake.mjs';

// OpenSpec (primary):
//   node intake.mjs --openspec <openspec-dir> --change <name> [--report <file.md>]
//     Validates the change (openspec/changes/<name>), prints the report; exit 0 = approved, 3 = blocked, 1 = invalid.
//     Needs two separate human approvals, never merged: AS IS baseline (openspec/baseline-approvals.json, hash of each stable
//     requirement of every affected capability) BEFORE any TO BE work, and TO BE per requirement
//     (openspec/changes/<name>/approvals.json). The harness never edits openspec/specs.
//   node intake.mjs --openspec <openspec-dir> --verify-baseline   (CI gate: approved AS IS content must be unchanged)
//   node intake.mjs --openspec <openspec-dir> --verify-archive <name>     (verify-only; never approves or merges)
// Legacy (converter only, writes an OpenSpec change, never openspec/specs):
//   node intake.mjs --specs <dir> --stories <dir> --openspec-out <openspec-dir> --change <name>
const args = process.argv.slice(2);
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const usage = 'usage: intake.mjs --openspec <openspec-dir> --change <name> [--report <file>]\n   or: intake.mjs --openspec <openspec-dir> --verify-baseline | --verify-archive <name>   (archive only via `openspec archive <name> --skip-specs`)\n   or: intake.mjs --specs <dir> --stories <dir> --openspec-out <openspec-dir> --change <name>   (legacy converter)';

const openspec = opt('--openspec');
const specs = opt('--specs');

if (specs) {
  const stories = opt('--stories');
  const dest = opt('--openspec-out');
  const change = opt('--change');
  if (opt('--out')) { console.error('FAIL: legacy intake no longer writes US files; use --openspec-out, then run --openspec on the result'); process.exit(2); }
  if (!stories || !dest || openspec || !CHANGE_ID.test(change ?? '')) { console.error(usage); process.exit(2); }
  const must = ['manifest.yaml', 'functional/capabilities.yaml', 'functional/business-rules.yaml', 'functional/behaviours.yaml', 'analysis/ambiguities.yaml'];
  const missing = must.filter((f) => !existsSync(join(specs, f)));
  if (missing.length) { console.error(`FAIL: specs package is missing: ${missing.join(', ')}`); process.exit(1); }
  const r = (f) => readFileSync(join(specs, f), 'utf8');
  const ctx = buildContext({
    capsYaml: r('functional/capabilities.yaml'), rulesYaml: r('functional/business-rules.yaml'),
    behavioursYaml: r('functional/behaviours.yaml'), ambiguitiesYamls: [r('analysis/ambiguities.yaml')], decisions: {},
  });
  const files = readdirSync(stories).filter((f) => /^US-.*\.md$/.test(f)).sort();
  const conv = convertLegacyToOpenspec(files.map((f) => ({ file: f, text: readFileSync(join(stories, f), 'utf8') })), ctx, change);
  const bad = conv.results.filter((x) => !x.ok);
  if (!conv.ok) {
    for (const x of bad) console.error(`INVALID ${x.id ?? x.file}${x.issues.map((m) => `\n    - ${m}`).join('')}`);
    if (!bad.length) console.error('FAIL: no legacy stories to convert');
    process.exit(1);
  }
  const root = resolve(dest);
  const targets = [...Object.keys(conv.files), `changes/${change}/LEGACY-CONVERSION-REPORT.md`];
  const clash = targets.filter((rel) => lexists(join(root, rel)));
  try {
    assertNoSymlinkDirs(root);
    for (const rel of targets) assertNoSymlinkDirs(root, dirname(rel) === '.' ? '' : dirname(rel));
    if (existsSync(join(root, 'specs'))) assertNoSymlinkDirs(root, 'specs');
  } catch (e) { console.error(`FAIL: ${e.message}`); process.exit(1); }
  if (clash.length) { console.error(`FAIL: refusing to overwrite existing file(s) in ${root}: ${clash.join(', ')}`); process.exit(1); }
  for (const [rel, text] of Object.entries(conv.files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  const summary = `converted ${conv.results.length} legacy stories into OpenSpec change ${change} (NOT approved: approve the AS IS baseline of affected capabilities first, then each TO BE requirement)`;
  writeFileSync(join(root, `changes/${change}/LEGACY-CONVERSION-REPORT.md`), `# Legacy conversion report\n\n${summary}\n\n${conv.notes.map((n) => `- ${n}`).join('\n') || '- (no legacy ambiguities)'}\n`);
  console.log(`${summary}\n${conv.notes.join('\n')}`);
  process.exit(0);
}

const change = opt('--change');
const verify = opt('--verify-archive');
const checkBaseline = args.includes('--verify-baseline');
if (!openspec || (!change && !verify && !checkBaseline)) { console.error(usage); process.exit(2); }
// Accept either the openspec directory or the repository root containing it.
const base = resolve(openspec);
const root = existsSync(join(base, 'changes')) || existsSync(join(base, 'specs')) ? base : join(base, 'openspec');
if (checkBaseline) {
  const v = verifyBaseline({ root });
  console.log(v.ok ? `OK AS IS baseline intact (${v.approved} approved requirements)` : `FAIL AS IS baseline violation\n${v.findings.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(v.ok ? 0 : 1);
}
if (verify) {
  const v = verifyArchive({ root, change: verify });
  console.log(v.ok ? `OK archive verified (${v.archive}); AS IS baseline untouched, nothing approved by this check` : `FAIL archive verification\n${v.findings.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(v.ok ? 0 : 1);
}
const c = loadChange({ root, change });
if (c.status !== 'active') { console.error(`FAIL: change ${change} is ${c.status}${c.errors?.map((e) => `\n  - ${e}`).join('') ?? ''}`); process.exit(1); }
if (c.errors.length) { console.error(`FAIL: invalid OpenSpec input\n${c.errors.map((e) => `  - ${e}`).join('\n')}`); process.exit(1); }
const rep = renderReport(c);
const out = opt('--report');
if (out) {
  const f = resolve(out);
  try { assertNoSymlinkDirs(dirname(f)); if (lexists(f) && lstatSync(f).isSymbolicLink()) throw new Error(`${f} is a symlink`); } catch (e) { console.error(`FAIL: ${e.message}`); process.exit(1); }
  writeFileSync(f, rep.text);
}
console.log(rep.text);
process.exit(rep.ok ? 0 : 3);
