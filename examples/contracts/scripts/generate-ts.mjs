import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename } from 'node:path';

mkdirSync('ts', { recursive: true });
const modules = readdirSync('openapi').filter((f) => f.endsWith('.yaml')).map((f) => basename(f, '.yaml'));
for (const m of modules) {
  const r = spawnSync('npx', ['openapi-typescript', `openapi/${m}.yaml`, '-o', `ts/${m}.d.ts`], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
writeFileSync('ts/index.d.ts', modules.map((m) => `export * as ${m.replace(/\W/g, '_')} from './${m}';`).join('\n') + '\n');
console.log(`generated ${modules.length} module(s)`);
