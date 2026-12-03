import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function walk(dir, exts, ignore = ['node_modules', 'target', 'dist', '.git', '.angular']) {
  const out = [];
  let entries = [];
  try { entries = readdirSync(dir); } catch { return out; }
  for (const name of entries) {
    if (ignore.includes(name)) continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) out.push(...walk(p, exts, ignore));
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

export const read = (p) => readFileSync(p, 'utf8');
