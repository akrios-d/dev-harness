import { join } from 'node:path';
import { walk, read } from './lib.mjs';

const GENERATED_DIR = /generated|api-client/i;

// Flags hand-written DTO-like declarations outside the generated client.
export function checkNoHandwrittenDtos(root) {
  const findings = [];
  for (const file of walk(join(root, 'src'), ['.ts'])) {
    if (GENERATED_DIR.test(file) || file.endsWith('.spec.ts')) continue;
    const text = read(file);
    const re = /export\s+(interface|class|type)\s+(\w+(Dto|Request|Response))\b/g;
    let m;
    while ((m = re.exec(text))) findings.push(`${file}: hand-written ${m[2]}`);
  }
  return { name: 'no-handwritten-dtos', ok: findings.length === 0, findings };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = checkNoHandwrittenDtos(process.cwd());
  console.log(r.ok ? 'PASS no-handwritten-dtos' : `FAIL\n${r.findings.join('\n')}`);
  process.exit(r.ok ? 0 : 1);
}
