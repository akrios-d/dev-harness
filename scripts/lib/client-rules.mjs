import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CLIENT_RULES_DIR = '.github/skills/client-rules/references';
const ROLES = ['frontend', 'backend', 'contracts', 'reviewer', 'all'];

function frontMatter(text) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
  const fields = {};
  for (const line of (block ?? '').split(/\r?\n/)) {
    const m = /^([\w-]+)\s*:\s*(.*)$/.exec(line);
    if (m) fields[m[1]] = m[2].trim().replace(/^\[|\]$/g, '');
  }
  return fields;
}

// Lists the client's best-practice docs that apply to a role. Returns references only (path, title, hash), never the content.
export function clientRuleDocs(root, role) {
  const dir = join(root, CLIENT_RULES_DIR);
  let names = [];
  try { names = readdirSync(dir).filter((n) => n.endsWith('.md') && n.toLowerCase() !== 'readme.md').sort(); } catch { return []; }
  const docs = [];
  for (const name of names) {
    const file = join(dir, name);
    if (lstatSync(file).isSymbolicLink()) throw new Error(`client rule ${name} must not be a symlink`);
    const bytes = readFileSync(file);
    const meta = frontMatter(bytes.toString('utf8'));
    const appliesTo = (meta['applies-to'] ?? 'all').split(',').map((v) => v.trim()).filter(Boolean);
    const unknown = appliesTo.filter((v) => !ROLES.includes(v));
    if (unknown.length) throw new Error(`client rule ${name}: applies-to has unknown role(s) ${unknown.join(', ')} (use ${ROLES.join(', ')})`);
    if (!meta.title) throw new Error(`client rule ${name}: front matter needs a title`);
    if (appliesTo.includes('all') || appliesTo.includes(role)) {
      docs.push({ path: `${CLIENT_RULES_DIR}/${name}`, title: meta.title, appliesTo, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
  }
  return docs;
}
