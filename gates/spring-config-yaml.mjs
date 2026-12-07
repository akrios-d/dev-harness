import { basename, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk } from './lib.mjs';

export function checkSpringConfigYaml(root) {
  const findings = walk(root, ['.properties', '.yml'])
    .filter((file) => /(?:^|[/\\])src[/\\](?:main|test)[/\\]resources[/\\]/.test(file)
      && /^application.*\.(?:properties|yml)$/i.test(basename(file)))
    .map((file) => `${relative(root, file)}: Spring configuration must use application.yaml or application-<profile>.yaml, never .properties or .yml`);
  return { name: 'spring-config-yaml', ok: findings.length === 0, findings };
}

export function checkSpringConfigYamlEvidence(record) {
  const entry = record?.springConfigYaml;
  const findings = [];
  if (entry?.status !== 'go') findings.push('springConfigYaml.status must be go');
  if (typeof entry?.evidence !== 'string' || !entry.evidence.trim() || /^<.*>$/.test(entry.evidence.trim())) {
    findings.push('record spring-config-yaml command and passing execution evidence');
  }
  return { name: 'spring-config-yaml-evidence', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = checkSpringConfigYaml(process.cwd());
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}`);
  for (const finding of r.findings) console.error(finding);
  process.exit(r.ok ? 0 : 1);
}
