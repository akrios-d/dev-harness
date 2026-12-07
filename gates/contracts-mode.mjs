import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { walk, read } from './lib.mjs';

// Contracts modes:
//   backend  recommended setup default: backend owns openapi/ and Maven generation.
//   repo     explicit alternative; also the legacy auto-detection fallback.
export const MODES = ['repo', 'backend'];

const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };

export function detectMode(stack, root, explicit) {
  if (explicit) return explicit;
  const installed = readJson(join(root, '.harness', 'install.json'))?.contractsMode;
  if (installed) return installed;
  if (stack === 'java') return existsSync(join(root, 'openapi')) ? 'backend' : 'repo';
  const scripts = readJson(join(root, 'package.json'))?.scripts ?? {};
  return scripts['generate:contracts'] ? 'backend' : 'repo';
}

// Returns a list of problems that stop the gates before they run.
export function backendModePreflight(stack, root) {
  const problems = [];
  if (stack === 'java') {
    const dir = join(root, 'openapi');
    const specs = existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)) : [];
    if (specs.length === 0) problems.push('openapi/*.yaml not found (backend-owned contract mode)');
    const pom = existsSync(join(root, 'pom.xml')) ? read(join(root, 'pom.xml')) : '';
    if (!pom.includes('openapi-generator-maven-plugin')) problems.push('pom.xml has no openapi-generator-maven-plugin (Maven generates the DTOs and the TypeScript package)');
  } else {
    const scripts = readJson(join(root, 'package.json'))?.scripts ?? {};
    if (!scripts['generate:contracts']) problems.push('package.json has no "generate:contracts" script (runs the backend Maven generation)');
  }
  return problems;
}

// Generated code must come from the build (target/), never be committed under src/.
export function checkNoCommittedGeneratedJava(root) {
  const findings = [];
  for (const file of walk(join(root, 'src'), ['.java'])) {
    if (/@Generated\(\s*value\s*=\s*"org\.openapitools/.test(read(file))) findings.push(`${file}: generated OpenAPI code committed under src/`);
  }
  return { name: 'no-generated-in-src', ok: findings.length === 0, findings };
}
