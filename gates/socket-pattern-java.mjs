import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, read } from './lib.mjs';

const clean = (text) => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"/g,
  (part) => part.replace(/[^\n]/g, ' '));
const framework = /^(?:org\.springframework|org\.hibernate|(?:jakarta|javax)\.(?:persistence|servlet|validation|inject)|java\.sql|com\.fasterxml|tools\.jackson|org\.openapitools)\b/;

export function checkJavaSocketPattern(root) {
  const files = walk(join(root, 'src', 'main', 'java'), ['.java']).map((file) => {
    const code = clean(read(file));
    return { file, code, pkg: code.match(/\bpackage\s+([\w.]+)\s*;/)?.[1],
      imports: [...code.matchAll(/\bimport\s+(?:static\s+)?([\w.*]+)\s*;/g)].map((m) => m[1]),
      port: code.match(/\bpublic\s+interface\s+(I[A-Z]\w*)\b/)?.[1],
      type: code.match(/\b(?:class|record)\s+(\w+)\b/)?.[1],
      implemented: code.match(/\bimplements\s+([^{]+)\{/)?.[1].split(',').map((n) => n.trim()) ?? [] };
  });
  if (files.length === 0) return { name: 'socket-pattern-java', ok: true, status: 'not-applicable', findings: [], modules: [], notApplicable: [] };
  const base = files.find((f) => /@SpringBootApplication\b/.test(f.code))?.pkg;
  if (!base) return { name: 'socket-pattern-java', ok: false, status: 'no-go',
    findings: ['cannot locate @SpringBootApplication base package; use the documented business-module layout'], modules: [], notApplicable: [] };
  const modules = new Map();
  for (const file of files) {
    if (!file.pkg?.startsWith(`${base}.`) || /(?:^|\.)generated(?:\.|$)/.test(file.pkg)) continue;
    const name = file.pkg.slice(base.length + 1).split('.')[0];
    if (!modules.has(name)) modules.set(name, []);
    modules.get(name).push(file);
  }
  const findings = [];
  const checked = [];
  const notApplicable = [];
  for (const [module, members] of modules) {
    const moduleRoot = `${base}.${module}`;
    const ports = members.filter((f) => f.port);
    const inbound = members.filter((f) => f.type && /@(?:RestController|Controller|RabbitListener|KafkaListener|Scheduled)\b/.test(f.code));
    const useCases = members.filter((f) => f.type && (f.pkg.includes('.application') || /UseCase$/.test(f.type)
      || (/@Service\b/.test(f.code) && !/\.(?:infrastructure|web)(?:\.|$)/.test(f.pkg))));
    const adapters = members.filter((f) => f.type && f.pkg.includes('.infrastructure')
      && /(?:Adapter|Repository|Store|Client)$/.test(f.type));
    const domain = members.filter((f) => f.type && (f.pkg.includes('.domain') || (f.pkg === moduleRoot && /\brecord\b/.test(f.code))));
    if (!inbound.length && !useCases.length && !adapters.length && !domain.length) {
      notApplicable.push(module);
      continue;
    }
    checked.push(module);
    const fail = (file, reason) => findings.push(`${relative(root, file.file)}: ${reason}`);
    const importedPort = (file, port) => file.pkg === port.pkg || file.imports.includes(`${port.pkg}.${port.port}`);
    const implementsPort = (file, port) => importedPort(file, port)
      && file.implemented.some((name) => name === port.port || name === `${port.pkg}.${port.port}`);
    const api = ports.filter((p) => p.pkg === moduleRoot);
    for (const port of ports) {
      if (!/\binterface\s+I[A-Z]\w*[^{}]*\{[\s\S]*?\S[\s\S]*?\}/.test(port.code)) fail(port, 'port must declare a non-empty interface');
    }
    for (const file of inbound) {
      if (!api.some((p) => importedPort(file, p) && new RegExp(`\\b${p.port}\\s+\\w+`).test(file.code))) {
        fail(file, 'inbound adapter must depend on a public module-root I* use-case port, not a concrete service');
      }
      if (!useCases.some((u) => api.some((p) => implementsPort(u, p)))) {
        fail(file, 'module needs a framework-free use case implementing its inbound I* port');
      }
    }
    for (const file of useCases) {
      if (!ports.some((p) => implementsPort(file, p))) fail(file, 'use case must implement an I* port');
    }
    for (const file of [...useCases, ...domain, ...ports]) {
      const bad = file.imports.filter((i) => framework.test(i)
        || /\.(?:web|infrastructure|generated|contracts)(?:\.|$)/.test(i));
      if (bad.length) fail(file, `domain/use-case/port must not import framework, HTTP DTO or infrastructure: ${bad.join(', ')}`);
    }
    for (const file of adapters) {
      if (!ports.some((p) => p.pkg !== moduleRoot && implementsPort(file, p))) {
        fail(file, 'persistence/external adapter must implement an internal I* outbound port');
      }
    }
  }
  return { name: 'socket-pattern-java', ok: findings.length === 0,
    status: checked.length ? (findings.length ? 'no-go' : 'go') : 'not-applicable',
    findings, modules: checked, notApplicable };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = checkJavaSocketPattern(process.cwd());
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} (${r.status})`);
  for (const finding of r.findings) console.error(finding);
  for (const module of r.notApplicable) console.log(`NOT-APPLICABLE ${module} (no business boundary)`);
  process.exit(r.ok ? 0 : 1);
}
