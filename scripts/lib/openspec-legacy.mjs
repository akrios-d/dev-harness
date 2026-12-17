// Legacy package (specs/ + generated user stories) -> an OpenSpec CHANGE (TO BE, ADDED requirements). Converter only:
// no US output, no inherited approvals, no invented behaviour beyond the validated legacy acceptance criteria.
// Output never touches openspec/specs (approved AS IS is immutable).
import { convertStory, parseAcTable, parseFrontmatter, screenName } from './intake.mjs';
import { slug } from './openspec.mjs';

const cell = (s) => (s && s.trim() ? s.trim() : '(unspecified)');

// stories: [{ file, text }]; ctx: buildContext() result. Returns { ok, files: {relPath: text}, results, notes }.
export function convertLegacyToOpenspec(stories, ctx, change) {
  const results = stories.map((s) => convertStory(s, { ...ctx, decisions: {} }));
  stories.forEach((s, i) => {
    const caps = parseFrontmatter(s.text).meta?.capabilities ?? [];
    if (caps.length > 1) {
      results[i].ok = false;
      results[i].issues.push(`references ${caps.length} capabilities (${caps.join(', ')}); no mapping rule to OpenSpec yet, split the story or reduce it to one capability`);
    }
  });
  const groups = new Map();
  const notes = [];
  stories.forEach((s, i) => {
    const r = results[i];
    if (!r.ok) return;
    const { meta, body } = parseFrontmatter(s.text);
    const capId = (meta.capabilities ?? [])[0];
    const cap = slug(capId || screenName(body) || meta.screen || 'legacy-unassigned') || 'legacy-unassigned';
    if (!groups.has(cap)) groups.set(cap, { capId, description: ctx.caps.get(capId)?.description ?? '', stories: [] });
    groups.get(cap).stories.push({ meta, body });
    for (const a of meta.ambiguities ?? []) notes.push(`${meta.id}: legacy ambiguity ${a} (${ctx.ambiguities.get(a)?.description ?? ''}) must be reviewed by a human`);
  });

  const files = {};
  for (const [cap, g] of groups) {
    const names = new Set();
    const reqs = g.stories.map(({ meta, body }) => {
      let name = meta.title.replace(/[\r\n]+/g, ' ').trim();
      if (names.has(slug(name))) name = `${name} (${meta.id})`;
      names.add(slug(name));
      const scenarios = parseAcTable(body).map((a) => [
        `#### Scenario: ${a.id}`,
        `- **GIVEN** ${cell(a.given)}`,
        `- **WHEN** ${cell(a.when)}`,
        `- **THEN** ${cell(a.then)}`,
        '',
      ].join('\n'));
      return [`### Requirement: ${name}`, `The system SHALL satisfy legacy story ${meta.id}: ${meta.title}.`, '', ...scenarios].join('\n');
    });
    files[`changes/${change}/specs/${cap}/spec.md`] = [
      `# ${cap} (delta from a legacy package, not approved)`,
      '',
      '## ADDED Requirements',
      '',
      reqs.join('\n'),
    ].join('\n');
  }
  files[`changes/${change}/proposal.md`] = [
    '# Proposal', '',
    '## Why', 'Converted from a legacy package. Context only: it approves nothing.', '',
    '## What Changes', ...[...groups].map(([cap, g]) => `- ${cap}${g.capId ? ` (legacy capability ${g.capId}: ${g.description})` : ''}`), '',
  ].join('\n');
  return { ok: results.every((r) => r.ok) && groups.size > 0, files, results, notes };
}
