// Intake of a legacy-migration package (specs/ + generated user stories) into harness-ready US files.
// No dependencies. The package is produced by a tool we do not control, so everything is validated here.

const list = (v) => (v ?? '').replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean);

export function parseFrontmatter(raw) {
  const text = raw.replace(/\r\n?/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: null, body: text };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
    if (!kv) continue;
    const v = kv[2].trim().replace(/^'(.*)'$/, '$1');
    meta[kv[1]] = v.startsWith('[') ? list(v) : v;
  }
  return { meta, body: text.slice(m[0].length) };
}

// Reads `- id: X` blocks of a spec yaml file; returns Map(id -> { description, confidence }).
export function parseIdBlocks(rawYaml, idPattern) {
  const yaml = rawYaml.replace(/\r\n?/g, '\n');
  const out = new Map();
  for (const block of yaml.split(/^\s*- id:\s*/m).slice(1)) {
    const id = block.split('\n')[0].trim();
    if (!idPattern.test(id)) continue;
    const pick = (k) => block.match(new RegExp(`^\\s+${k}:\\s*(.+)$`, 'm'))?.[1]?.trim() ?? '';
    out.set(id, { description: pick('description'), confidence: pick('confidence'), type: pick('type') });
  }
  return out;
}

export const topStatus = (yaml) => yaml.match(/^status:\s*(\S+)/m)?.[1] ?? '';

export function parseAcTable(body) {
  return [...body.replace(/\r\n?/g, '\n').matchAll(/^\|\s*(AC-\d+)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|\s*$/gm)].map((m) => ({
    id: m[1], given: m[2].trim(), when: m[3].trim(), then: m[4].trim(),
  }));
}

export function section(raw, heading) {
  const body = raw.replace(/\r\n?/g, '\n');
  const m = body.match(new RegExp(`^## ${heading}[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'));
  return m ? m[1].trim() : '';
}

export const screenName = (body) => body.match(/^Screen:\s*\*\*([^*]+)\*\*/m)?.[1]?.trim() ?? '';

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ctx: { caps, rules, scenarios, ambiguities: Map, specStatus, decisions: {approved: [], resolved: {}} }
export function convertStory({ file, text }, ctx) {
  const { meta, body } = parseFrontmatter(text);
  const issues = [];
  const blockers = [];
  if (!meta?.id || !meta.title) {
    return { file, ok: false, issues: ['frontmatter must have id and title'], blockers: [], md: null };
  }
  const dec = ctx.decisions ?? {};
  const approved = (dec.approved ?? []).includes(meta.id);
  const resolved = dec.resolved ?? {};

  for (const [key, known] of [['capabilities', ctx.caps], ['business_rules', ctx.rules], ['scenarios', ctx.scenarios], ['ambiguities', ctx.ambiguities]]) {
    for (const ref of meta[key] ?? []) if (!known.has(ref)) issues.push(`${key}: ${ref} not found in specs`);
  }
  const acs = parseAcTable(body);
  if (acs.length === 0) issues.push('no acceptance criteria table (| AC-nn | Given | When | Then |)');

  if (!approved && (meta.implementation_readiness === 'blocked' || /review/.test(meta.status ?? ''))) {
    blockers.push(`story is "${meta.status}" / readiness "${meta.implementation_readiness}": approve it in decisions.approved`);
  }
  const open = (meta.ambiguities ?? []).filter((a) => !(a in resolved));
  for (const a of open) blockers.push(`${a} unresolved: decide it or record "ASSUMPTION: ..." in decisions.resolved`);
  if (ctx.specStatus && ctx.specStatus !== 'approved' && !approved) {
    blockers.push(`specs status is "${ctx.specStatus}"`);
  }

  const ready = issues.length === 0 && blockers.length === 0;
  const moduleName = slug(screenName(body) || meta.screen || meta.id);
  const rules = (meta.business_rules ?? []).map((r) => `- ${r}: ${ctx.rules.get(r)?.description ?? '(missing)'}`);
  const decided = (meta.ambiguities ?? []).filter((a) => a in resolved).map((a) => `- ${a}: ${resolved[a]}`);
  const questions = section(body, 'Open Questions');

  const md = [
    `# ${meta.id}: ${meta.title}`,
    '',
    '- Jira: (link)',
    `- Module: \`${moduleName}\``,
    '- Contract impact: new',
    '- Contract version: 0.0.0',
    `- Readiness: ${ready ? 'ready' : 'blocked'}`,
    `- Source: screen ${meta.screen ?? '?'}, capabilities ${(meta.capabilities ?? []).join(', ') || '-'}, scenarios ${(meta.scenarios ?? []).join(', ') || '-'}`,
    '',
    '## Story',
    section(body, 'User Story').split('\n').filter(Boolean)[0] ?? meta.title,
    '',
    '## Acceptance criteria',
    ...acs.map((a) => `- ${a.id}: Given ${a.given} When ${a.when} Then ${a.then}`),
    '',
    '## Rules, states, errors',
    ...(rules.length ? rules : ['- (none recovered)']),
    '',
    '## Decisions and assumptions',
    ...(decided.length ? decided : ['- (none yet)']),
    '',
    ...(blockers.length ? ['## Blockers', ...blockers.map((b) => `- ${b}`), ''] : []),
    '## Open questions (from source package)',
    questions || '(none)',
    '',
  ].join('\n');

  return { file, id: meta.id, ok: issues.length === 0, ready, issues, blockers, md };
}

export function buildContext({ capsYaml, rulesYaml, behavioursYaml, ambiguitiesYamls, decisions }) {
  return {
    caps: parseIdBlocks(capsYaml, /^CAP-/),
    rules: parseIdBlocks(rulesYaml, /^BR-/),
    scenarios: parseIdBlocks(behavioursYaml, /^SC-/),
    ambiguities: new Map(ambiguitiesYamls.flatMap((y) => [...parseIdBlocks(y, /^AMB-/)])),
    specStatus: topStatus(capsYaml),
    decisions,
  };
}
