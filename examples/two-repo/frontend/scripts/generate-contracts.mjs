// Runs Maven (the single generation entrypoint) in the backend repo, so target/generated-clients/typescript
// exists for the file: dependency on @team/contracts. Backend location: BACKEND_DIR (default ../backend).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const backend = resolve(process.env.BACKEND_DIR ?? '../backend');
if (!existsSync(join(backend, 'pom.xml'))) {
  console.error(`backend not found at ${backend}. Set BACKEND_DIR to the backend repo path.`);
  process.exit(1);
}
const wrapper = join(backend, process.platform === 'win32' ? 'mvnw.cmd' : 'mvnw');
const r = spawnSync(wrapper, ['-B', '-q', '-f', join(backend, 'pom.xml'), 'generate-sources'], { stdio: 'inherit', shell: process.platform === 'win32' });
if (r.status !== 0) process.exit(r.status ?? 1);
if (!existsSync(join(backend, 'target', 'generated-clients', 'typescript', 'package.json'))) {
  console.error('TypeScript client not generated (is -Dcontracts.ts.skip=true set?).');
  process.exit(1);
}
console.log('contracts generated; run `npm install` here to link @team/contracts');
