// Generates TypeScript types from the backend-owned OpenAPI files. Run by Maven (exec-maven-plugin, generate-sources):
//   node generate.mjs <openapi-dir> <out-dir> [version]
// Output is a local npm package (@team/contracts) the frontend installs via file:. It lives in target/, never in src/.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function moduleNames(files) {
  return files.filter((f) => /\.ya?ml$/.test(f)).map((f) => basename(f).replace(/\.ya?ml$/, '')).sort();
}

export function buildIndex(modules) {
  return modules.map((m) => `export * as ${m.replace(/\W/g, '_')} from './${m}';`).join('\n') + '\n';
}

function main() {
  const [specDir, outDir, version = '0.1.0'] = process.argv.slice(2);
  if (!specDir || !outDir) { console.error('usage: generate.mjs <openapi-dir> <out-dir> [version]'); process.exit(2); }
  const modules = moduleNames(readdirSync(specDir));
  if (modules.length === 0) { console.error(`no OpenAPI files in ${specDir}`); process.exit(1); }
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, 'ts'), { recursive: true });
  const bin = join(resolve(fileURLToPath(import.meta.url), '..'), 'node_modules', '.bin', process.platform === 'win32' ? 'openapi-typescript.cmd' : 'openapi-typescript');
  for (const m of modules) {
    const file = readdirSync(specDir).find((f) => f.replace(/\.ya?ml$/, '') === m);
    const r = spawnSync(bin, [join(specDir, file), '-o', join(outDir, 'ts', `${m}.d.ts`)], { stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  writeFileSync(join(outDir, 'ts', 'index.d.ts'), buildIndex(modules));
  writeFileSync(join(outDir, 'package.json'), JSON.stringify({ name: '@team/contracts', version, types: 'ts/index.d.ts', files: ['ts'] }, null, 2) + '\n');
  console.log(`generated ${modules.length} module(s) into ${outDir}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
