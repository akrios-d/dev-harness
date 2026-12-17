// OpenSpec core: deterministic, dependency-free reader for the real OpenSpec layout.
//   openspec/specs/<capability>/spec.md              stable specs (AS IS)
//   openspec/changes/<change>/specs/<cap>/spec.md    delta specs (TO BE: ADDED/MODIFIED/REMOVED/RENAMED Requirements)
//   openspec/changes/<change>/{proposal,design,tasks}.md   context only, never a source of behaviour or approval
//   openspec/changes/archive/<date>-<change>/        archived change (after `openspec archive`)
// The work item of the harness is a change. Human approval is recorded per requirement in the extra file
// openspec/changes/<change>/approvals.json and is bound to the sha256 of the requirement block.
// A TO BE approval authorises implementation only; archive verification checks the result and never approves.
// Input is not trusted: everything is validated here and failures are explicit.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, relative, isAbsolute, sep, dirname } from 'node:path';

const norm = (s) => s.replace(/\r\n?/g, '\n');
export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const DELTA = /^(ADDED|MODIFIED|REMOVED|RENAMED)\s+Requirements\s*$/i;
const STEP = /^\s*[-*]\s+(?:\*\*)?(GIVEN|WHEN|THEN|AND)(?:\*\*)?:?\s+(\S.*)$/;
const GAP_MARK = /\b(TBD|TODO|NEEDS CLARIFICATION)\b|\[\?\]/;
const CHANGE_NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;
const HASH = /^[a-f0-9]{64}$/;
export const CHANGE_ID = CHANGE_NAME;
// Work item id of a run-record: the OpenSpec change. Legacy `us` ids are accepted read-only until migrated.
export const WORK_ID = /^(?:[a-z0-9][a-z0-9-]{0,59}|US-[A-Za-z0-9-]{1,60})$/;
export const workId = (record) => record?.change ?? record?.us;

// lstat-based: true for any entry, including symlinks (dangling too).
export const lexists = (p) => { try { lstatSync(p); return true; } catch { return false; } };
const isSymlink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };

// Throws if `base` or any existing directory component of `rel` under it is a symlink.
export function assertNoSymlinkDirs(base, rel = '') {
  let cur = base;
  if (isSymlink(cur)) throw new Error(`${cur} is a symlink`);
  for (const part of rel.split('/').filter(Boolean)) {
    cur = join(cur, part);
    if (isSymlink(cur)) throw new Error(`${cur} is a symlink`);
  }
}

function readRegular(file) {
  const st = lstatSync(file);
  if (!st.isFile()) throw new Error(`${file} is not a regular file (symlinks are refused)`);
  return readFileSync(file, 'utf8');
}
function listDirs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).filter((d) => !d.name.startsWith('.')).map((d) => {
    if (d.isSymbolicLink()) throw new Error(`${join(dir, d.name)} is a symlink`);
    return d;
  }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
}

// Parses one spec document. mode 'stable' = "## Requirements"; mode 'delta' = "## ADDED|MODIFIED|REMOVED|RENAMED Requirements".
// Returns { items, renames, errors }. Each item: { kind, name, slug, line, text, scenarios, raw, blockHash, hash }.
export function parseSpecDoc(raw, file, mode) {
  const lines = norm(raw).split('\n');
  const errors = [];
  const items = [];
  const renames = [];
  let kind = '';
  let req = null;
  let scn = null;
  let fence = false;
  let renameFrom = null;
  lines.forEach((line, i) => {
    const n = i + 1;
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = fence ? null : line.match(/^(#{1,6})\s+(.*?)\s*$/);
    if (h) {
      const level = h[1].length;
      const title = h[2];
      if (level === 2) {
        req = null; scn = null;
        if (mode === 'stable') {
          if (DELTA.test(title)) errors.push(`${file}:${n}: delta section "${title}" is not allowed in a stable spec (TO BE belongs in openspec/changes)`);
          kind = title.toLowerCase() === 'requirements' ? 'STABLE' : '';
        } else {
          const d = title.match(DELTA);
          if (title.toLowerCase() === 'requirements') errors.push(`${file}:${n}: a delta spec must use "## ADDED|MODIFIED|REMOVED|RENAMED Requirements", not "## Requirements"`);
          kind = d ? d[1].toUpperCase() : '';
        }
        return;
      }
      if (level === 3 && /^Requirement:/i.test(title) && kind && kind !== 'RENAMED') {
        const name = title.replace(/^Requirement:\s*/i, '').trim();
        req = { kind, name, slug: slug(name), line: n, textLines: [], scenarios: [], raw: [line] };
        if (!name) errors.push(`${file}:${n}: requirement without a name`);
        items.push(req); scn = null;
        return;
      }
      if (level === 4 && /^Scenario:/i.test(title) && req) {
        const name = title.replace(/^Scenario:\s*/i, '').trim();
        scn = { name, slug: slug(name), line: n, steps: [] };
        if (!name) errors.push(`${file}:${n}: scenario without a name`);
        req.scenarios.push(scn); req.raw.push(line);
        return;
      }
      if (level <= 4) { req = null; scn = null; }
    }
    if (kind === 'RENAMED' && !fence) {
      const m = line.match(/^\s*[-*]\s+(FROM|TO):\s*`?###\s+Requirement:\s*(.+?)`?\s*$/i);
      if (m && m[1].toUpperCase() === 'FROM') renameFrom = m[2];
      else if (m) {
        if (renameFrom == null) errors.push(`${file}:${n}: RENAMED TO without a preceding FROM`);
        else renames.push({ from: renameFrom, to: m[2], line: n });
        renameFrom = null;
      }
      return;
    }
    if (!req) return;
    req.raw.push(line);
    const st = fence ? null : line.match(STEP);
    if (scn && st) {
      const k = st[1].toUpperCase();
      const prev = scn.steps.at(-1);
      if (k === 'AND' && !prev) errors.push(`${file}:${n}: AND without a preceding step`);
      scn.steps.push({ kind: k === 'AND' ? prev?.kind ?? 'AND' : k, text: st[2].trim(), line: n });
    } else if (!scn) req.textLines.push(line);
  });
  if (renameFrom != null) errors.push(`${file}: RENAMED FROM "${renameFrom}" has no TO`);

  const seen = new Set();
  for (const r of items) {
    r.text = r.textLines.join('\n').trim();
    r.blockHash = sha(r.raw.join('\n').replace(/[ \t]+$/gm, '').trim());
    r.hash = sha(`${r.kind}\n${r.blockHash}`);
    if (seen.has(r.slug)) errors.push(`${file}:${r.line}: duplicate requirement "${r.name}"`);
    seen.add(r.slug);
    if (r.kind === 'REMOVED') continue;
    if (!/\b(SHALL|MUST)\b/.test(r.text)) errors.push(`${file}:${r.line}: requirement "${r.name}" has no normative SHALL/MUST statement`);
    if (r.scenarios.length === 0) errors.push(`${file}:${r.line}: requirement "${r.name}" has no scenario`);
    const sn = new Set();
    for (const s of r.scenarios) {
      if (sn.has(s.slug)) errors.push(`${file}:${s.line}: duplicate scenario "${s.name}" in "${r.name}"`);
      sn.add(s.slug);
      for (const k of ['WHEN', 'THEN']) {
        if (!s.steps.some((x) => x.kind === k)) errors.push(`${file}:${s.line}: scenario "${s.name}" has no ${k}`);
      }
    }
  }
  if (items.length === 0 && renames.length === 0) {
    errors.push(`${file}: no requirements found under ${mode === 'stable' ? '"## Requirements"' : 'ADDED/MODIFIED/REMOVED/RENAMED Requirements'}`);
  }
  return { items, renames, errors };
}

const stepText = (s, k) => s.steps.filter((x) => x.kind === k).map((x) => x.text).join(' and ') || '(unspecified)';

function readStable(root, cap, errors) {
  const f = join(root, 'specs', cap, 'spec.md');
  if (!lexists(f)) return new Map();
  const rel = `openspec/specs/${cap}/spec.md`;
  const parsed = parseSpecDoc(readRegular(f), rel, 'stable');
  errors.push(...parsed.errors);
  return new Map(parsed.items.map((r) => [r.slug, r]));
}

// An approval's evidenceRef must be a repo-relative text file (the human decision record: sign-off, exported ticket or
// PR approval) whose sha256 is pinned in evidenceSha256. This proves the record exists and is unchanged since approval.
// It does NOT authenticate who wrote it: approvedBy/role are recorded identities, not verified ones.
function evidenceError(repoRoot, a, label) {
  if (typeof a.evidenceRef !== 'string' || !a.evidenceRef.trim() || isAbsolute(a.evidenceRef)) return `${label}: evidenceRef must be a repo-relative file`;
  if (!HASH.test(a.evidenceSha256 ?? '')) return `${label}: evidenceSha256 (sha256 of the evidenceRef file) is required`;
  const file = resolve(repoRoot, a.evidenceRef);
  const rel = relative(repoRoot, file);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`)) return `${label}: evidenceRef is outside the repository`;
  try {
    if (lstatSync(file).isSymbolicLink() || !lstatSync(file).isFile()) return `${label}: evidenceRef ${a.evidenceRef} is not a regular file`;
    const bytes = readFileSync(file);
    if (!bytes.length || bytes.includes(0)) return `${label}: evidenceRef ${a.evidenceRef} is empty or binary`;
    if (createHash('sha256').update(bytes).digest('hex') !== a.evidenceSha256) return `${label}: evidenceRef ${a.evidenceRef} changed since it was recorded`;
  } catch { return `${label}: evidenceRef ${a.evidenceRef} does not exist`; }
  return null;
}

// Limited, tolerant reader for the change's .openspec.yaml (flat `key: value` lines only; no YAML dependency). Metadata is
// informational context: it is never an approval and never a source of behaviour.
function readChangeMeta(cdir, change, errors) {
  const f = join(cdir, '.openspec.yaml');
  const out = { exists: false, schema: null, created: null, warnings: [] };
  if (!lexists(f)) return out;
  out.exists = true;
  let raw;
  try { raw = readRegular(f); } catch (e) { errors.push(`changes/${change}/.openspec.yaml: ${e.message}`); return out; }
  norm(raw).split('\n').forEach((line, i) => {
    if (!line.trim() || /^\s*#/.test(line) || /^---\s*$/.test(line)) return;
    const m = line.match(/^([A-Za-z][\w-]*):\s*(.*?)\s*(?:\s#.*)?$/);
    if (!m) { out.warnings.push(`.openspec.yaml:${i + 1}: unsupported line ignored (only flat "key: value" is read)`); return; }
    const v = m[2].replace(/^(["'])(.*)\1$/, '$2');
    if (m[1] === 'schema') {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(v)) errors.push(`changes/${change}/.openspec.yaml:${i + 1}: schema must be a lowercase name, got "${v}"`); else out.schema = v;
    } else if (m[1] === 'created') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) errors.push(`changes/${change}/.openspec.yaml:${i + 1}: created must be YYYY-MM-DD, got "${v}"`); else out.created = v;
    }
  });
  return out;
}

function readApprovals(cdir, change, errors, repoRoot) {
  const f = join(cdir, 'approvals.json');
  const out = { exists: false, entries: new Map(), contractImpact: null, resolved: {} };
  if (!lexists(f)) return out;
  out.exists = true;
  let data;
  try { data = JSON.parse(readRegular(f)); } catch (e) { errors.push(`changes/${change}/approvals.json: ${e.message}`); return out; }
  const where = `changes/${change}/approvals.json`;
  for (const a of data.approvals ?? []) {
    const ok = a && typeof a.ref === 'string' && HASH.test(a.sha256 ?? '') && a.kind === 'to-be'
      && typeof a.approvedBy === 'string' && a.approvedBy.trim() && typeof a.evidenceRef === 'string' && a.evidenceRef.trim();
    if (!ok) errors.push(`${where}: each approval needs {"kind":"to-be","ref":"<capability>/<requirement-slug>","sha256","approvedBy","evidenceRef"} (AS IS approvals never authorise a change)`);
    else {
      const bad = evidenceError(repoRoot, a, `${where} ${a.ref}`);
      if (bad) errors.push(bad); else out.entries.set(a.ref, a);
    }
  }
  if (data.contractImpact !== undefined) {
    const c = data.contractImpact;
    if (!c || !['new', 'changed', 'none'].includes(c.value) || !c.approvedBy?.trim?.() || !c.evidenceRef?.trim?.()) {
      errors.push(`${where}: contractImpact needs {"value":"new|changed|none","approvedBy","evidenceRef"}`);
    } else {
      const bad = evidenceError(repoRoot, c, `${where} contractImpact`);
      if (bad) errors.push(bad); else out.contractImpact = c;
    }
  }
  if (data.resolved !== undefined) {
    if (!data.resolved || typeof data.resolved !== 'object' || Object.values(data.resolved).some((v) => typeof v !== 'string' || !v.trim())) errors.push(`${where}: resolved must map gap ids to non-empty text`);
    else out.resolved = data.resolved;
  }
  return out;
}

// AS IS baseline approvals live OUTSIDE any change: openspec/baseline-approvals.json. They approve what the stable specs
// say today and never authorise a change; a change's own approvals.json never counts as baseline approval.
function readBaseline(root, errors) {
  const repoRoot = dirname(resolve(root));
  const f = join(root, 'baseline-approvals.json');
  const out = new Map();
  if (!lexists(f)) return out;
  let data;
  try { data = JSON.parse(readRegular(f)); } catch (e) { errors.push(`baseline-approvals.json: ${e.message}`); return out; }
  for (const a of data.approvals ?? []) {
    const ok = a && typeof a.ref === 'string' && HASH.test(a.sha256 ?? '') && a.kind === 'as-is' && ['PO', 'BA'].includes(a.role)
      && typeof a.approvedBy === 'string' && a.approvedBy.trim() && typeof a.evidenceRef === 'string' && a.evidenceRef.trim();
    if (!ok) errors.push('baseline-approvals.json: each approval needs {"kind":"as-is","ref":"<capability>/<requirement-slug>","sha256","role":"PO|BA","approvedBy":"<identity>","evidenceRef"}');
    else {
      const bad = evidenceError(repoRoot, a, `baseline-approvals.json ${a.ref}`);
      if (bad) errors.push(bad); else out.set(a.ref, a);
    }
  }
  return out;
}

const deriveImpact = (items, renames) => (items.length + renames.length === 0 ? 'none'
  : items.every((x) => x.kind === 'ADDED') && !renames.length ? 'new' : 'changed');

// Loads one change as the harness work item. Never throws for content problems: they become `errors`/`blockers`.
export function loadChange({ root, change }) {
  if (!CHANGE_NAME.test(change ?? '')) return { status: 'invalid', errors: [`change name must be kebab-case (a-z, 0-9, "-"): ${change}`], blockers: [] };
  const cdir = join(root, 'changes', change);
  if (!lexists(cdir)) {
    const archived = listDirs(join(root, 'changes', 'archive')).filter((d) => new RegExp(`^\\d{4}-\\d{2}-\\d{2}-${change}$`).test(d));
    return { status: archived.length ? 'archived' : 'missing', id: change, archive: archived, errors: [], blockers: [] };
  }
  const errors = [];
  try { assertNoSymlinkDirs(cdir); } catch (e) { return { status: 'invalid', id: change, errors: [e.message], blockers: [] }; }
  const caps = listDirs(join(cdir, 'specs')).filter((c) => lexists(join(cdir, 'specs', c, 'spec.md')));
  if (caps.length === 0) errors.push(`changes/${change}/specs/<capability>/spec.md not found: a change needs at least one delta spec`);
  const approvals = readApprovals(cdir, change, errors, dirname(resolve(root)));
  const metadata = readChangeMeta(cdir, change, errors);
  const items = [];
  const renames = [];
  const canonical = [];
  const stableByCap = new Map();
  for (const cap of caps) {
    const rel = `openspec/changes/${change}/specs/${cap}/spec.md`;
    const text = readRegular(join(cdir, 'specs', cap, 'spec.md'));
    canonical.push(`## ${cap}\n${norm(text).replace(/[ \t]+$/gm, '').trim()}\n`);
    const parsed = parseSpecDoc(text, rel, 'delta');
    errors.push(...parsed.errors);
    const stable = readStable(root, cap, errors);
    stableByCap.set(cap, stable);
    for (const it of parsed.items) {
      if (it.kind === 'ADDED' && stable.has(it.slug)) errors.push(`${rel}:${it.line}: ADDED requirement "${it.name}" already exists in the stable spec (use MODIFIED)`);
      if ((it.kind === 'MODIFIED' || it.kind === 'REMOVED') && !stable.has(it.slug)) errors.push(`${rel}:${it.line}: ${it.kind} requirement "${it.name}" does not exist in the stable spec`);
      items.push({ ...it, cap, file: rel, ref: `${cap}/${it.slug}` });
    }
    for (const r of parsed.renames) {
      if (!stable.has(slug(r.from))) errors.push(`${rel}:${r.line}: RENAMED FROM "${r.from}" does not exist in the stable spec`);
      const hash = sha(`RENAMED\n${r.from}\n${r.to}`);
      renames.push({ ...r, cap, file: rel, ref: `${cap}/${slug(r.to)}`, hash, kind: 'RENAMED', name: `${r.from} -> ${r.to}` });
    }
  }
  const approvable = [...items, ...renames];
  // Precondition: the AS IS baseline of every affected capability must be approved and hash-fresh BEFORE any TO BE work.
  const baselineErrors = [];
  const baselineApprovals = readBaseline(root, baselineErrors);
  const baselineBlockers = [...baselineErrors];
  for (const [cap, stable] of stableByCap) {
    for (const r of stable.values()) {
      const ref = `${cap}/${r.slug}`;
      const a = baselineApprovals.get(ref);
      if (!a) baselineBlockers.push(`AS IS baseline ${ref} not approved: add {"kind":"as-is","ref":"${ref}","sha256":"${r.hash}","role":"PO|BA","approvedBy":"<identity>","evidenceRef":"<ref>"} to openspec/baseline-approvals.json`);
      else if (a.sha256 !== r.hash) baselineBlockers.push(`approved AS IS requirement ${ref} was modified after approval (now sha256 ${r.hash}); the approved baseline is frozen, restore the approved content`);
    }
  }
  for (const [ref] of baselineApprovals) {
    const [cap, rslug] = ref.split('/');
    if (stableByCap.has(cap) && !stableByCap.get(cap).has(rslug)) baselineBlockers.push(`approved AS IS requirement ${ref} no longer exists in the stable spec; the approved baseline is immutable`);
  }
  const blockers = [];
  const acs = [];
  const gaps = [];
  for (const it of approvable) {
    const a = approvals.entries.get(it.ref);
    if (!a) blockers.push(`${it.kind} requirement ${it.ref} not approved TO BE: add {"kind":"to-be","ref":"${it.ref}","sha256":"${it.hash}","approvedBy":"<human>","evidenceRef":"<ref>"} to approvals.json`);
    else if (a.sha256 !== it.hash) blockers.push(`approval of ${it.ref} is stale (requirement changed; current sha256 ${it.hash})`);
    // Traceability: a TO BE requirement is derived from approved AS IS. TO BE stays freely editable (an edit only makes its
    // approval stale); the AS IS it points to never changes.
    if (a && (it.kind === 'ADDED' || it.kind === 'RENAMED')) {
      const from = Array.isArray(a.derivedFrom) ? a.derivedFrom : [];
      if (from.length === 0) blockers.push(`${it.ref}: TO BE approval needs "derivedFrom": ["<capability>/<requirement-slug>"] naming the approved AS IS requirement(s) it derives from`);
      for (const f of from) {
        const [fc, fs] = String(f).split('/');
        const stable = fc ? (stableByCap.get(fc) ?? readStable(root, fc, [])) : null;
        if (!stable?.has(fs)) blockers.push(`${it.ref}: derivedFrom ${f} is not an AS IS requirement in openspec/specs`);
        else if (baselineApprovals.get(f)?.sha256 !== stable.get(fs).hash) blockers.push(`${it.ref}: derivedFrom ${f} is not an approved, fresh AS IS requirement`);
      }
    }
    if (it.kind === 'ADDED' || it.kind === 'MODIFIED') {
      (it.raw.join('\n').match(new RegExp(GAP_MARK.source, 'g')) ?? []).forEach((_, k) => {
        const id = `${it.ref}#gap-${k + 1}`;
        gaps.push(id);
        if (!(id in approvals.resolved)) blockers.push(`${id} unresolved: decide it or record "ASSUMPTION: ..." in approvals.json resolved`);
      });
      for (const s of it.scenarios) acs.push({ id: `${it.ref}/${s.slug}`, text: `Given ${stepText(s, 'GIVEN')} When ${stepText(s, 'WHEN')} Then ${stepText(s, 'THEN')}` });
    }
  }
  for (const ref of approvals.entries.keys()) {
    if (!approvable.some((x) => x.ref === ref)) blockers.push(`approval for ${ref} matches no requirement in this change (remove it)`);
  }
  const impact = deriveImpact(items, renames);
  const ci = approvals.contractImpact;
  if (!ci) blockers.push(`contract impact not confirmed by a human: add "contractImpact": {"value":"${impact}","approvedBy":"<human>","evidenceRef":"<ref>"} to approvals.json`);
  else if (ci.value !== impact && !ci.overrideReason?.trim?.()) blockers.push(`confirmed contract impact "${ci.value}" differs from the one derived from the deltas ("${impact}"); correct it or add overrideReason`);
  if (acs.length === 0 && !approvable.some((x) => x.kind === 'REMOVED' || x.kind === 'RENAMED')) blockers.push('no scenarios in ADDED/MODIFIED requirements (acceptance criteria are scenarios)');
  const others = listDirs(join(root, 'changes')).filter((c) => c !== 'archive' && c !== change)
    .flatMap((c) => listDirs(join(root, 'changes', c, 'specs')).filter((cap) => caps.includes(cap)).map((cap) => `${c} (${cap})`));
  for (const o of others) blockers.push(`another active change touches the same capability: ${o}; archive or discard one before this is ready`);
  if (errors.length) blockers.unshift(...errors.map((e) => `invalid OpenSpec input: ${e}`));

  const text = canonical.join('\n');
  return {
    status: 'active', id: change, path: `openspec/changes/${change}`, sha256: sha(text), text,
    module: caps.join(', '), impact, derivedImpact: impact, acs,
    baselineBlockers, readiness: blockers.length || baselineBlockers.length ? 'blocked' : 'approved', blockers, errors, requirements: approvable, gaps, metadata,
    context: ['proposal.md', 'design.md', 'tasks.md'].filter((f) => lexists(join(cdir, f))),
  };
}

export function renderReport(c) {
  if (c.status !== 'active') return { text: `# Intake report\n\nchange ${c.id ?? ''}: ${c.status}\n${c.errors.map((e) => `- ${e}`).join('\n')}\n`, ok: false };
  const lines = c.requirements.map((r) => `${r.kind.padEnd(8)} ${r.ref} sha256=${r.hash}`);
  const text = [
    '# Intake report', '',
    `change: ${c.id} | readiness: ${c.readiness} | module: ${c.module} | derived contract impact: ${c.impact} | scenarios: ${c.acs.length}`,
    `fingerprint (sha256 of the normalized delta specs): ${c.sha256}`,
    `context (not behaviour, not approval): ${c.context.join(', ') || '(none)'}`,
    `metadata (.openspec.yaml, informational only): ${c.metadata?.exists ? `schema=${c.metadata.schema ?? '(none)'} created=${c.metadata.created ?? '(none)'}` : '(none)'}${c.metadata?.warnings?.length ? ` | ${c.metadata.warnings.join('; ')}` : ''}`, '',
    'Source of behaviour: delta specs of this change (TO BE). Approvals in approvals.json authorise implementation of these requirements only; they are not an AS IS approval.', '',
    '```', ...lines, '```', '',
    '## AS IS baseline (must be approved before any TO BE work)', '', ...(c.baselineBlockers.length ? c.baselineBlockers.map((b) => `- ${b}`) : ['- approved and fresh']), '',
    '## Blockers', '', ...(c.blockers.length ? c.blockers.map((b) => `- ${b}`) : ['- (none)']), '',
    '## Acceptance criteria (scenario refs)', '', ...c.acs.map((a) => `- ${a.id}: ${a.text}`), '',
  ].join('\n');
  return { text, ok: c.readiness === 'approved' };
}

// Immutability gate for the approved AS IS baseline (run it in CI). Every approved requirement must still exist with the
// exact approved content, and every stable requirement must be approved: edits, deletions, additions and merges of a TO BE
// into openspec/specs/** are all reported. Never writes, never approves.
export function verifyBaseline({ root }) {
  const findings = [];
  const baseline = readBaseline(root, findings);
  const seen = new Set();
  for (const cap of listDirs(join(root, 'specs'))) {
    for (const r of readStable(root, cap, findings).values()) {
      const ref = `${cap}/${r.slug}`;
      seen.add(ref);
      const b = baseline.get(ref);
      if (!b) findings.push(`${ref}: stable requirement is not approved AS IS (added or merged after the baseline was approved?)`);
      else if (b.sha256 !== r.hash) findings.push(`${ref}: approved AS IS content was modified (approved ${b.sha256}, now ${r.hash}); the approved baseline is immutable`);
    }
  }
  for (const ref of baseline.keys()) if (!seen.has(ref)) findings.push(`${ref}: approved AS IS requirement was removed or renamed; the approved baseline is immutable`);
  if (baseline.size === 0 && findings.length === 0) findings.push('no approved AS IS baseline (openspec/baseline-approvals.json)');
  return { ok: findings.length === 0, findings, approved: baseline.size };
}

// Verify-only archive check. The approved AS IS baseline is immutable: the harness never merges or edits
// openspec/specs/**, and nothing here assumes that archiving updated the stable specs (how an implemented TO BE becomes
// nothing here promotes it to a new AS IS). It checks that the archived change still carries a TO BE approval matching each
// archived requirement and that the AS IS baseline of its capabilities is still approved and unchanged. Never approves.
export function verifyArchive({ root, change }) {
  const findings = [];
  if (!CHANGE_NAME.test(change ?? '')) return { ok: false, findings: [`invalid change name: ${change}`] };
  const dirs = listDirs(join(root, 'changes', 'archive')).filter((d) => new RegExp(`^\\d{4}-\\d{2}-\\d{2}-${change}$`).test(d));
  if (dirs.length !== 1) return { ok: false, findings: [dirs.length ? `several archive folders match ${change}` : `change ${change} is not archived`] };
  const adir = join(root, 'changes', 'archive', dirs[0]);
  try { assertNoSymlinkDirs(adir); } catch (e) { return { ok: false, findings: [e.message] }; }
  const approvals = readApprovals(adir, change, findings, dirname(resolve(root)));
  if (!approvals.exists) findings.push('archived change has no approvals.json: nothing proves the archived requirements were approved TO BE');
  const caps = listDirs(join(adir, 'specs')).filter((c) => lexists(join(adir, 'specs', c, 'spec.md')));
  if (caps.length === 0) findings.push('archived change has no delta specs');
  for (const cap of caps) {
    const parsed = parseSpecDoc(readRegular(join(adir, 'specs', cap, 'spec.md')), `archive/${dirs[0]}/specs/${cap}/spec.md`, 'delta');
    findings.push(...parsed.errors);
    for (const it of parsed.items) {
      const a = approvals.entries.get(`${cap}/${it.slug}`);
      if (!a || a.sha256 !== it.hash) findings.push(`${cap}/${it.slug}: archived ${it.kind} requirement has no TO BE approval matching its content`);
    }
    for (const r of parsed.renames) {
      const a = approvals.entries.get(`${cap}/${slug(r.to)}`);
      if (!a || a.sha256 !== sha(`RENAMED\n${r.from}\n${r.to}`)) findings.push(`${cap}/${slug(r.to)}: archived rename has no TO BE approval matching its content`);
    }
  }
  findings.push(...verifyBaseline({ root }).findings);
  return { ok: findings.length === 0, findings, archive: `openspec/changes/archive/${dirs[0]}`, asIsUpdatedByHarness: false };
}

// New runs write `change`; existing telemetry can still use `userStory.us`.
export function runIdentity(telemetry) {
  if (telemetry.change) return telemetry.change;
  const legacy = telemetry.userStory;
  return legacy ? { change: legacy.us, repo: legacy.repo, contractVersion: legacy.contractVersion ?? null } : {};
}
