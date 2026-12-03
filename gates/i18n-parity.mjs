import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const flatten = (o, p = '') =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flatten(v, `${p}${k}.`) : [`${p}${k}`]));

// All locale files must define the same keys as the source locale (en).
export function checkI18nParity(root, source = 'en') {
  const dir = ['public/i18n', 'src/assets/i18n'].map((d) => join(root, d)).find(existsSync);
  if (!dir) return { name: 'i18n-parity', ok: false, findings: ['no i18n folder (public/i18n or src/assets/i18n)'] };
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  if (!files.includes(`${source}.json`)) return { name: 'i18n-parity', ok: false, findings: [`missing ${source}.json`] };
  const keys = (f) => new Set(flatten(JSON.parse(readFileSync(join(dir, f), 'utf8'))));
  const base = keys(`${source}.json`);
  const findings = [];
  for (const f of files.filter((f) => f !== `${source}.json`)) {
    const k = keys(f);
    for (const x of base) if (!k.has(x)) findings.push(`${f}: missing ${x}`);
    for (const x of k) if (!base.has(x)) findings.push(`${f}: extra ${x}`);
  }
  return { name: 'i18n-parity', ok: findings.length === 0, findings };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = checkI18nParity(process.cwd());
  console.log(r.ok ? 'PASS i18n-parity' : `FAIL\n${r.findings.join('\n')}`);
  process.exit(r.ok ? 0 : 1);
}
