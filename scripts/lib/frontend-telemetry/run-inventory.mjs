import { readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { readPrivateInput } from './run-inputs.mjs';
import { localChange } from './local-api.mjs';

export function inventory(root, harness, state, screens) {
  const skills = [];
  for (const dir of ['skills', 'stacks/angular/skills']) {
    const folder = join(harness, dir);
    if (lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
      for (const item of readdirSync(folder, { withFileTypes: true })) {
        if (!item.isDirectory() || !/^[a-z0-9-]+$/.test(item.name)) continue;
        const stat = lstatSync(join(harness, dir, item.name, 'SKILL.md'), { throwIfNoEntry: false });
        if (stat?.isFile()) skills.push({ name: item.name, bytes: stat.size });
      }
    }
  }
  skills.sort((a,b) => b.bytes - a.bytes);
  const counts = { DesignSystem: 0, Local: 0, Extend: 0, Compose: 0, Create: 0, Unknown: 0 };
  const read = (path) => {
    const text = readPrivateInput(root, path);
    return text == null ? null : JSON.parse(text);
  };
  const ids = new Set([...(state.ids ?? []), ...(state.tasks ?? []).map(t => t.id), ...screens]
    .filter(id => typeof id === 'string' && /^[\w-]+$/.test(id)));
  if (!ids.size) return { skills, components: null };
  const catalog = read('private/.harness/catalog.json');
  const ds = new Set((catalog?.components ?? []).flatMap(c => String(c.selector).split(',').map(s => s.trim())));
  const locals = catalog?.locals ?? [];
  const plan = new Map();
  for (const id of ids) {
    const spec = read(`private/.harness/specs/${id}/spec.json`);
    for (const c of spec?.components ?? []) {
      const key = c.selector ?? c.name;
      if (key && !plan.has(key)) plan.set(key, ds.has(key) ? 'DesignSystem' :
        locals.some(x => x.selector === key || x.name === key) ? 'Local' : 'Unknown');
    }
    for (const m of spec?.missing ?? []) {
      const key = m.api?.selector ?? m.proposedName;
      if (!key) continue;
      const prior = locals.find(x => x.selector === key || x.name === m.proposedName);
      if (plan.get(key) === 'Extend') continue;
      plan.set(key, prior && m.api ? (localChange(prior, m).changes.length ? 'Extend' : 'Local') :
        m.base ? 'Compose' : prior || !catalog ? 'Unknown' : 'Create');
    }
  }
  for (const choice of plan.values()) counts[choice]++;
  return { skills, components: plan.size ? counts : null };
}
