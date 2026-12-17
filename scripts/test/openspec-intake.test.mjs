import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, symlinkSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runIdentity, loadChange, parseSpecDoc, renderReport, verifyArchive, verifyBaseline } from '../lib/openspec.mjs';
import { buildContext } from '../lib/intake.mjs';
import { convertLegacyToOpenspec } from '../lib/openspec-legacy.mjs';
import { readiness } from '../lib/driver.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'intake.mjs');
const STABLE = `# auth Specification

## Purpose
Legacy sign in (AS IS).

## Requirements

### Requirement: Password sign in
The system SHALL let a registered user sign in.

#### Scenario: Valid credentials
- **GIVEN** a registered user
- **WHEN** valid credentials are submitted
- **THEN** a session is opened
`;
const DELTA = `## ADDED Requirements

### Requirement: Magic link sign in
The system SHALL let a registered user sign in with a one-time link.

#### Scenario: Link used once
- **GIVEN** a valid link
- **WHEN** it is opened
- **THEN** a session is opened
- **AND** the link is invalidated
`;
const ev = (root, name = 'ticket-1') => {
  const file = join(dirname(root), 'decisions', `${name}.md`);
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, `Human decision record ${name}\n`);
  return { evidenceRef: `decisions/${name}.md`, evidenceSha256: createHash('sha256').update(readFileSync(file)).digest('hex') };
};
const w = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
function project({ stable = STABLE, delta = DELTA } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'osp-'));
  const root = join(dir, 'openspec');
  if (stable) w(join(root, 'specs/auth/spec.md'), stable);
  if (delta) w(join(root, 'changes/magic/specs/auth/spec.md'), delta);
  w(join(root, 'changes/magic/proposal.md'), '# Proposal\nContext only. Readiness: approved\n');
  return { dir, root };
}
const stableHashes = (root) => parseSpecDoc(readFileSync(join(root, 'specs/auth/spec.md'), 'utf8'), 'x', 'stable').items;
const asIs = (root, extra = {}) => w(join(root, 'baseline-approvals.json'), JSON.stringify({ approvals: stableHashes(root).map((r) => ({
  kind: 'as-is', ref: `auth/${r.slug}`, sha256: r.hash, role: 'PO', approvedBy: 'jane.po', ...ev(root, 'ticket-1'), ...extra })) }));
const toBe = (root, over = {}, impact = 'new') => {
  const c = loadChange({ root, change: 'magic' });
  w(join(root, 'changes/magic/approvals.json'), JSON.stringify({
    approvals: c.requirements.map((r) => ({ kind: 'to-be', ref: r.ref, sha256: r.hash, approvedBy: 'sam.ba', ...ev(root, 'ticket-2'), derivedFrom: ['auth/password-sign-in'], ...over })),
    contractImpact: { value: impact, approvedBy: 'sam.ba', ...ev(root, 'ticket-2') },
  }));
};

test('parser: requirements and scenarios become stable ids; empty specs fail explicitly', () => {
  const p = parseSpecDoc(DELTA, 'd.md', 'delta');
  assert.deepEqual(p.errors, []);
  assert.equal(p.items[0].kind, 'ADDED');
  assert.ok(parseSpecDoc('## Requirements\n', 's.md', 'stable').errors.length > 0);
  assert.ok(parseSpecDoc('## ADDED Requirements\n\n### Requirement: X\nThe system SHALL x.\n', 'd.md', 'delta').errors.length > 0);
});

test('TO BE work is blocked until the AS IS baseline is approved with PO/BA role and identity', () => {
  const { root } = project();
  const c = loadChange({ root, change: 'magic' });
  assert.equal(c.readiness, 'blocked');
  assert.match(c.baselineBlockers.join('\n'), /AS IS baseline auth\/password-sign-in not approved/);
  asIs(root, { role: 'developer' });
  assert.match(loadChange({ root, change: 'magic' }).baselineBlockers.join('\n'), /role/);
  asIs(root, { approvedBy: ' ' });
  assert.ok(loadChange({ root, change: 'magic' }).baselineBlockers.length > 0);
});

test('AS IS and TO BE approvals are separate; both are needed; proposal text approves nothing', () => {
  const { root } = project();
  asIs(root);
  let c = loadChange({ root, change: 'magic' });
  assert.deepEqual(c.baselineBlockers, []);
  assert.equal(c.readiness, 'blocked');
  assert.match(c.blockers.join('\n'), /not approved TO BE/);
  toBe(root);
  c = loadChange({ root, change: 'magic' });
  assert.deepEqual(c.blockers, []);
  assert.equal(c.readiness, 'approved');
  assert.equal(readiness(c).ok ?? readiness(c).blockers?.length === 0, true);
  assert.equal(renderReport(c).ok, true);
  // a TO BE approval entry can never serve as an AS IS approval
  const only = project();
  w(join(only.root, 'baseline-approvals.json'), JSON.stringify({ approvals: [{ kind: 'to-be', ref: 'auth/password-sign-in', sha256: '0'.repeat(64), role: 'PO', approvedBy: 'x', evidenceRef: 'y' }] }));
  assert.ok(loadChange({ root: only.root, change: 'magic' }).baselineBlockers.length > 0);
});

test('TO BE is refinable: editing it makes its approval stale; AS IS traceability is mandatory', () => {
  const { root } = project();
  asIs(root);
  toBe(root);
  assert.equal(loadChange({ root, change: 'magic' }).readiness, 'approved');
  const before = loadChange({ root, change: 'magic' }).sha256;
  writeFileSync(join(root, 'changes/magic/specs/auth/spec.md'), DELTA.replace('one-time link', 'one-time link valid for ten minutes'));
  const c = loadChange({ root, change: 'magic' });
  assert.notEqual(c.sha256, before);
  assert.equal(c.readiness, 'blocked');
  assert.match(c.blockers.join('\n'), /stale/);
  toBe(root);
  assert.equal(loadChange({ root, change: 'magic' }).readiness, 'approved');
  toBe(root, { derivedFrom: [] });
  assert.match(loadChange({ root, change: 'magic' }).blockers.join('\n'), /derivedFrom/);
  toBe(root, { derivedFrom: ['auth/does-not-exist'] });
  assert.match(loadChange({ root, change: 'magic' }).blockers.join('\n'), /not an AS IS requirement/);
});

test('approved AS IS is immutable: edits, additions and removals are detected by the gate and block TO BE', () => {
  const { root } = project();
  asIs(root);
  assert.equal(verifyBaseline({ root }).ok, true);
  const spec = join(root, 'specs/auth/spec.md');
  writeFileSync(spec, STABLE.replace('sign in.', 'sign in or reset.'));
  assert.match(verifyBaseline({ root }).findings.join('\n'), /immutable/);
  assert.match(loadChange({ root, change: 'magic' }).baselineBlockers.join('\n'), /modified after approval/);
  writeFileSync(spec, `${STABLE}\n### Requirement: Merged\nThe system SHALL be merged.\n\n#### Scenario: S\n- **WHEN** a\n- **THEN** b\n`);
  assert.match(verifyBaseline({ root }).findings.join('\n'), /not approved AS IS/);
  writeFileSync(spec, '# auth\n\n## Requirements\n\n### Requirement: Other\nThe system SHALL other.\n\n#### Scenario: S\n- **WHEN** a\n- **THEN** b\n');
  assert.match(verifyBaseline({ root }).findings.join('\n'), /removed or renamed/);
});

test('delta consistency, gap markers and concurrent changes block', () => {
  let p = project({ delta: DELTA.replace('Magic link sign in', 'Password sign in') });
  asIs(p.root);
  assert.match(loadChange({ root: p.root, change: 'magic' }).errors.concat(loadChange({ root: p.root, change: 'magic' }).blockers).join('\n'), /exist/i);
  p = project({ delta: DELTA.replace('one-time link', 'one-time link TBD') });
  asIs(p.root); toBe(p.root);
  assert.match(loadChange({ root: p.root, change: 'magic' }).blockers.join('\n'), /gap/);
  p = project();
  asIs(p.root); toBe(p.root);
  w(join(p.root, 'changes/other/specs/auth/spec.md'), DELTA.replace('Magic link', 'Other'));
  assert.match(loadChange({ root: p.root, change: 'magic' }).blockers.join('\n'), /other/);
});

test('verify-archive is verify-only: needs --skip-specs semantics, flags merged specs', () => {
  const { root } = project();
  asIs(root); toBe(root);
  assert.match(verifyArchive({ root, change: 'magic' }).findings.join('\n'), /not archived/);
  renameSync(join(root, 'changes/magic'), join(root, 'changes/archive-tmp'));
  mkdirSync(join(root, 'changes/archive'), { recursive: true });
  renameSync(join(root, 'changes/archive-tmp'), join(root, 'changes/archive/2026-01-02-magic'));
  const ok = verifyArchive({ root, change: 'magic' });
  assert.deepEqual(ok.findings, []);
  assert.equal(ok.asIsUpdatedByHarness, false);
  // an archive that merged the delta into the stable spec (no --skip-specs) is a violation
  writeFileSync(join(root, 'specs/auth/spec.md'), `${STABLE}\n${DELTA.replace('## ADDED Requirements\n', '')}`);
  assert.equal(verifyArchive({ root, change: 'magic' }).ok, false);
  assert.equal(loadChange({ root, change: 'magic' }).status, 'archived');
});

test('symlinked inputs are refused', () => {
  const { root, dir } = project();
  mkdirSync(join(dir, 'elsewhere'));
  writeFileSync(join(dir, 'elsewhere/approvals.json'), '{}');
  symlinkSync(join(dir, 'elsewhere/approvals.json'), join(root, 'changes/magic/approvals.json'));
  const c = loadChange({ root, change: 'magic' });
  assert.ok(c.errors.length > 0 || c.blockers.length > 0);
});

test('CLI: report, exit codes, verify-baseline, no US output', () => {
  const { dir, root } = project();
  assert.equal(spawnSync('node', [CLI, '--openspec', root, '--change', 'magic'], { encoding: 'utf8' }).status, 3);
  asIs(root); toBe(root);
  const out = join(dir, 'report.md');
  const ok = spawnSync('node', [CLI, '--openspec', root, '--change', 'magic', '--report', out], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(readFileSync(out, 'utf8'), /auth\/magic-link-sign-in/);
  assert.equal(spawnSync('node', [CLI, '--openspec', root, '--verify-baseline'], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('node', [CLI, '--openspec', root, '--change', 'nope'], { encoding: 'utf8' }).status, 1);
  assert.equal(existsSync(join(dir, 'contracts')), false);
});

const caps = 'status: pending_human_review\ncapabilities:\n  - id: CAP-001\n    description: Sign in\n';
const story = (id, title) => ({ file: `${id}.md`, text: `---\nid: ${id}\nscreen: SCR-1\ntitle: ${title}\nstatus: draft_review_required\nimplementation_readiness: blocked\ncapabilities: [CAP-001]\nbusiness_rules: []\nscenarios: []\nambiguities: []\n---\n## User Story\nx\n\nScreen: **Common.Login**.\n\n## Acceptance Criteria\n| ID | Given | When | Then |\n|---|---|---|---|\n| AC-01 | valid | submit | opens |\n` });

test('legacy converter emits an OpenSpec change only (never stable specs), unapproved', () => {
  const ctx = buildContext({ capsYaml: caps, rulesYaml: '', behavioursYaml: '', ambiguitiesYamls: [''], decisions: {} });
  const conv = convertLegacyToOpenspec([story('US-001', 'Sign in')], ctx, 'legacy-import');
  assert.equal(conv.ok, true);
  const rels = Object.keys(conv.files);
  assert.ok(rels.every((r) => r.startsWith('changes/legacy-import/')));
  const spec = rels.find((r) => r.endsWith('spec.md'));
  const p = parseSpecDoc(conv.files[spec], spec, 'delta');
  assert.deepEqual(p.errors, []);
  assert.equal(p.items[0].kind, 'ADDED');
  assert.ok(!Object.values(conv.files).some((t) => /## Harness|approvedBy/.test(t)));
});

test('legacy CLI writes a change, refuses overwrite and --out', () => {
  const dir = mkdtempSync(join(tmpdir(), 'leg-'));
  for (const d of ['specs/functional', 'specs/analysis', 'stories']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'specs/manifest.yaml'), 'x: 1\n');
  writeFileSync(join(dir, 'specs/functional/capabilities.yaml'), caps);
  writeFileSync(join(dir, 'specs/functional/business-rules.yaml'), 'business_rules:\n');
  writeFileSync(join(dir, 'specs/functional/behaviours.yaml'), 'behaviours:\n');
  writeFileSync(join(dir, 'specs/analysis/ambiguities.yaml'), 'ambiguities:\n');
  writeFileSync(join(dir, 'stories/US-001.md'), story('US-001', 'Sign in').text);
  const base = ['--specs', join(dir, 'specs'), '--stories', join(dir, 'stories'), '--change', 'legacy-import'];
  assert.equal(spawnSync('node', [CLI, ...base, '--out', join(dir, 'o')], { encoding: 'utf8' }).status, 2);
  const run = () => spawnSync('node', [CLI, ...base, '--openspec-out', join(dir, 'openspec')], { encoding: 'utf8' });
  assert.equal(run().status, 0);
  assert.ok(existsSync(join(dir, 'openspec/changes/legacy-import/proposal.md')));
  assert.equal(existsSync(join(dir, 'openspec/specs')), false);
  assert.equal(run().status, 1);
});

test('migrate-us rewrites a legacy run-record to a change, drops approvals, never overwrites a backup', async () => {
  const { migrateRecord } = await import('../migrate-us.mjs');
  const rec = { us: 'US-001', repo: 'backend', readinessAssessment: { score: 90 }, humanApprovals: { readiness: { status: 'go' } },
    readinessSources: [{ id: 'a', linkedUserStories: ['US-001'] }], userStoryRepository: 'backend' };
  const { record, dropped } = migrateRecord(rec, 'US-001', 'orders-flow');
  assert.equal(record.change, 'orders-flow');
  assert.equal('us' in record, false);
  assert.deepEqual(record.readinessSources[0].linkedChanges, ['orders-flow']);
  assert.deepEqual(dropped, ['readinessAssessment', 'humanApprovals.readiness']);
  assert.throws(() => migrateRecord(rec, 'US-002', 'x-y'), /expected US-002/);
  assert.throws(() => migrateRecord(rec, 'US-001', 'Bad Name'), /invalid change name/);
});

test('approval evidence must be an existing, unchanged repo file; missing or edited records invalidate approval', () => {
  const { root } = project();
  asIs(root, { evidenceRef: 'decisions/missing.md' });
  assert.match(verifyBaseline({ root }).findings.join('\n'), /evidenceRef decisions\/missing.md does not exist/);
  asIs(root);
  assert.ok(!/evidence/.test(verifyBaseline({ root }).findings.join('\n')));
  writeFileSync(join(dirname(root), 'decisions/ticket-1.md'), 'edited after approval\n');
  assert.match(verifyBaseline({ root }).findings.join('\n'), /changed since it was recorded/);
  asIs(root, { evidenceRef: '../outside.md' });
  assert.match(verifyBaseline({ root }).findings.join('\n'), /outside the repository/);
});

test('standard docs, templates, briefs and examples use OpenSpec terms, not US ids', () => {
  const base = join(dirname(fileURLToPath(import.meta.url)), '../..');
  const bad = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', '.git', 'test'].includes(e.name)) continue;
    const f = join(d, e.name);
    if (e.isDirectory()) walk(f); else if (/\.(md|java|ts|json|mjs)$/.test(e.name) && /US-(EXAMPLE|xxx|\d)|userStory:|userStoryRepository(?!\b.*legacy)/.test(readFileSync(f, 'utf8'))) bad.push(f.slice(base.length));
  } };
  for (const d of ['core', 'examples', 'stacks', 'adapters', 'docs']) walk(join(base, d));
  assert.deepEqual(bad.filter((f) => !/migrate|legacy/i.test(f)), []);
});

test('run identity is change-centric and still reads legacy userStory telemetry', () => {
  assert.deepEqual(runIdentity({ change: { change: 'c1', repo: 'r', contractVersion: '1' } }), { change: 'c1', repo: 'r', contractVersion: '1' });
  assert.equal(runIdentity({ userStory: { us: 'US-1', repo: 'r', contractVersion: '1' } }).change, 'US-1');
});

// Real OpenSpec CLI, version pinned. Fails in CI when the CLI cannot be fetched; skipped explicitly elsewhere (offline).
const OPENSPEC = '@fission-ai/openspec@2.4.1';
const osCli = (cwd, ...a) => spawnSync('npx', ['-y', OPENSPEC, ...a], { cwd, encoding: 'utf8', env: { ...process.env, OPENSPEC_TELEMETRY: '0', NO_COLOR: '1' } });
const cliProbe = osCli(tmpdir(), '--version');
const cliOk = cliProbe.status === 0 && cliProbe.stdout.includes('2.4.1');
const hashTree = (dir) => {
  const out = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
    const f = join(d, e.name);
    if (e.isDirectory()) walk(f); else out.push(`${f.slice(dir.length)}:${createHash('sha256').update(readFileSync(f)).digest('hex')}`);
  } };
  walk(dir); return out.join('\n');
};

test('real OpenSpec CLI: validate --strict, archive --skip-specs leaves AS IS intact, harness verifies', { skip: !cliOk && !process.env.CI && `pinned OpenSpec CLI ${OPENSPEC} unavailable (offline); set CI=1 to make this fail instead` }, () => {
  assert.ok(cliOk, `pinned OpenSpec CLI ${OPENSPEC} could not run: ${cliProbe.stderr || cliProbe.error}`);
  const { dir, root } = project({ stable: STABLE.replace('Legacy sign in (AS IS).', 'Legacy password sign in behaviour of the current system, recorded as the approved AS IS baseline.') });
  w(join(root, 'changes/magic/proposal.md'), '## Why\nUsers want passwordless sign in.\n\n## What Changes\n- Add magic link sign in.\n');
  asIs(root); toBe(root);
  const v = osCli(dir, 'validate', '--all', '--strict');
  assert.equal(v.status, 0, v.stdout + v.stderr);
  assert.equal(spawnSync('node', [CLI, '--openspec', root, '--verify-baseline'], { encoding: 'utf8' }).status, 0);
  const before = hashTree(join(root, 'specs'));
  assert.ok(before.length > 0);
  const a = osCli(dir, 'archive', 'magic', '--skip-specs', '-y');
  assert.equal(a.status, 0, a.stdout + a.stderr);
  assert.equal(hashTree(join(root, 'specs')), before, 'archive --skip-specs must not touch openspec/specs');
  assert.equal(existsSync(join(root, 'changes/magic')), false);
  for (const flags of [['--verify-baseline'], ['--verify-archive', 'magic']]) {
    const r = spawnSync('node', [CLI, '--openspec', root, ...flags], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
});

const REMOVED_ONLY = `## REMOVED Requirements

### Requirement: Password sign in
**Reason**: Replaced by passwordless sign in.
**Migration**: Use magic links.
`;
const longStable = () => STABLE.replace('Legacy sign in (AS IS).', 'Legacy password sign in behaviour of the current system, recorded as the approved AS IS baseline.');
const removedProject = () => {
  const p = project({ stable: longStable(), delta: REMOVED_ONLY });
  w(join(p.root, 'changes/magic/proposal.md'), '## Why\nPasswords are retired.\n\n## What Changes\n- Remove password sign in.\n');
  return p;
};

test('REMOVED-only change: needs its own TO BE approval, requires the requirement in AS IS, never edits AS IS', () => {
  const { root } = removedProject();
  asIs(root);
  const before = readFileSync(join(root, 'specs/auth/spec.md'), 'utf8');
  let c = loadChange({ root, change: 'magic' });
  assert.deepEqual(c.errors, []);
  assert.equal(c.readiness, 'blocked');
  assert.match(c.blockers.join('\n'), /REMOVED requirement auth\/password-sign-in not approved TO BE/);
  toBe(root, {}, 'changed');
  c = loadChange({ root, change: 'magic' });
  assert.equal(c.readiness, 'approved', c.blockers.join('\n'));
  assert.equal(c.impact, 'changed');
  assert.equal(readFileSync(join(root, 'specs/auth/spec.md'), 'utf8'), before);
  const r = spawnSync('node', [CLI, '--openspec', root, '--change', 'magic'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  // removing something that is not in the AS IS is rejected
  w(join(root, 'changes/magic/specs/auth/spec.md'), REMOVED_ONLY.replace('Password sign in', 'Ghost'));
  assert.match(loadChange({ root, change: 'magic' }).blockers.join('\n'), /REMOVED requirement "Ghost" does not exist in the stable spec/);
});

test('.openspec.yaml is read tolerantly, validated, and never approves anything', () => {
  const { root } = project();
  asIs(root); toBe(root);
  w(join(root, 'changes/magic/.openspec.yaml'), '# meta\nschema: spec-driven\ncreated: 2026-01-02  # day\nreadiness: approved\n  nested: ignored\n');
  let c = loadChange({ root, change: 'magic' });
  assert.deepEqual({ schema: c.metadata.schema, created: c.metadata.created }, { schema: 'spec-driven', created: '2026-01-02' });
  assert.equal(c.metadata.warnings.length, 1);
  assert.equal(c.readiness, 'approved');
  assert.match(renderReport(c).text, /schema=spec-driven created=2026-01-02/);
  w(join(root, 'changes/magic/.openspec.yaml'), 'schema: Bad Name\ncreated: yesterday\n');
  c = loadChange({ root, change: 'magic' });
  assert.equal(c.readiness, 'blocked');
  assert.match(c.blockers.join('\n'), /schema must be[\s\S]*created must be YYYY-MM-DD/);
  rmSync(join(root, 'changes/magic/approvals.json'));
  w(join(root, 'changes/magic/.openspec.yaml'), 'schema: spec-driven\nstatus: approved\n');
  assert.equal(loadChange({ root, change: 'magic' }).readiness, 'blocked');
});

test('real OpenSpec CLI: REMOVED-only change validates, archives with --skip-specs and verifies', { skip: !cliOk && !process.env.CI && `pinned OpenSpec CLI ${OPENSPEC} unavailable (offline); set CI=1 to make this fail instead` }, () => {
  assert.ok(cliOk, `pinned OpenSpec CLI ${OPENSPEC} could not run: ${cliProbe.stderr || cliProbe.error}`);
  const { dir, root } = removedProject();
  w(join(root, 'changes/magic/.openspec.yaml'), 'schema: spec-driven\ncreated: 2026-01-02\n');
  asIs(root); toBe(root, {}, 'changed');
  const v = osCli(dir, 'validate', '--all', '--strict');
  assert.equal(v.status, 0, v.stdout + v.stderr);
  const before = hashTree(join(root, 'specs'));
  const a = osCli(dir, 'archive', 'magic', '--skip-specs', '-y');
  assert.equal(a.status, 0, a.stdout + a.stderr);
  assert.equal(hashTree(join(root, 'specs')), before);
  for (const flags of [['--verify-baseline'], ['--verify-archive', 'magic']]) {
    const r = spawnSync('node', [CLI, '--openspec', root, ...flags], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
});
