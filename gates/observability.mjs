import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, read } from './lib.mjs';

// Lexical paths only: not a YAML parser (anchors, sequences and profile merges need review).
function yamlPaths(source) {
  const paths = new Map();
  const parents = [];
  for (const line of source.split('\n')) {
    const match = line.match(/^(\s*)([\w.-]+):(?:\s+(.*))?\s*$/);
    if (!match) continue;
    const [, indent, key, value = ''] = match;
    while (parents.length && parents.at(-1).indent >= indent.length) parents.pop();
    const path = [...parents.map((p) => p.key), key].join('.');
    paths.set(path, value.replace(/\s+#.*$/, '').replace(/^['"]|['"]$/g, '').trim());
    if (!value.trim()) parents.push({ indent: indent.length, key });
  }
  return paths;
}

const sourceOnly = (text) => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g,
  (part) => part.startsWith('//') || part.startsWith('/*') ? part.replace(/[^\n]/g, ' ') : part);
const realText = (value) => typeof value === 'string' && value.trim() && !/^<.*>$/.test(value.trim());

export function checkObservability(root, stack) {
  const findings = [];
  const requireMatch = (text, pattern, message) => { if (!pattern.test(text)) findings.push(message); };
  if (stack === 'java') {
    const pomFile = join(root, 'pom.xml');
    const pom = existsSync(pomFile) ? read(pomFile).replace(/<!--[\s\S]*?-->/g, '') : '';
    const runtimePom = pom.replace(/<(dependencyManagement|build|profiles)>[\s\S]*?<\/\1>/g, '');
    const dependencies = [...runtimePom.matchAll(/<dependency>[\s\S]*?<\/dependency>/g)]
      .map((m) => m[0]).filter((d) => !/<scope>\s*(?:test|provided)\s*<\/scope>/.test(d)).join('\n');
    requireMatch(dependencies, /<artifactId>\s*spring-boot-starter-actuator\s*<\/artifactId>/, 'pom.xml: add runtime spring-boot-starter-actuator');
    requireMatch(dependencies, /<artifactId>\s*micrometer-(?:core|registry-otlp|tracing-bridge-otel)\s*<\/artifactId>/, 'pom.xml: declare Micrometer instrumentation/metrics');
    requireMatch(dependencies, /<artifactId>\s*(?:spring-boot-starter-opentelemetry|micrometer-tracing-bridge-otel)\s*<\/artifactId>/, 'pom.xml: add OpenTelemetry tracing integration');
    const config = join(root, 'src/main/resources/application.yaml');
    const paths = yamlPaths(existsSync(config) ? read(config) : '');
    const requireValue = (key, pattern) => {
      if (!pattern.test(paths.get(key) ?? '')) findings.push(`application.yaml: configure ${key}`);
    };
    for (const endpoint of ['health', 'info', 'metrics']) {
      requireValue('management.endpoints.web.exposure.include', new RegExp(`\\b${endpoint}\\b`));
    }
    requireValue('management.endpoint.health.probes.enabled', /^true$/);
    requireValue('management.tracing.propagation.type', /\bw3c\b/i);
    requireValue('management.tracing.sampling.probability', /\S/);
    requireValue('management.opentelemetry.tracing.export.otlp.endpoint', /\S/);
    requireValue('management.otlp.metrics.export.url', /\S/);
    requireValue('logging.structured.format.console', /^(?:logstash|ecs|gelf)$/);
  } else if (stack === 'angular') {
    const sources = walk(join(root, 'src'), ['.ts'])
      .filter((f) => !/\.(?:spec|test|d)\.ts$|[/\\](?:generated|__tests__)[/\\]/.test(f))
      .map((f) => sourceOnly(read(f)));
    if (!sources.some((s) => /\bHttpInterceptorFn\b|\bimplements\s+HttpInterceptor\b/.test(s)
      && /['"]X-Correlation-ID['"]/i.test(s) && /['"]traceparent['"]/i.test(s))) {
      findings.push('src/: add an HTTP interceptor for X-Correlation-ID and W3C traceparent');
    }
    if (!sources.some((s) => /\bimplements\s+ErrorHandler\b/.test(s) && /\bhandleError\s*\(/.test(s))) {
      findings.push('src/: add a centralized ErrorHandler implementation');
    }
    const all = sources.join('\n');
    requireMatch(all, /\bwithInterceptors(?:FromDi)?\s*\(/, 'src/: register HTTP interceptors');
    requireMatch(all, /\bprovide\s*:\s*ErrorHandler\b/, 'src/: register the centralized ErrorHandler provider');
    for (const metric of ['onCLS', 'onINP', 'onLCP']) requireMatch(all, new RegExp(`\\b${metric}\\s*\\(`), `src/: register web-vitals ${metric}`);
  } else {
    findings.push('stack must be java or angular');
  }
  return { name: 'observability', ok: findings.length === 0, findings };
}

export function checkObservabilityEvidence(record) {
  const entry = record?.observability;
  const findings = [];
  if (entry?.status !== 'go') findings.push('observability.status must be go');
  for (const key of ['evidence', 'signals', 'privacy']) {
    if (!realText(entry?.[key])) findings.push(`record observability.${key} (execution log, signal checks and privacy verification)`);
  }
  return { name: 'observability-evidence', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const stack = args[args.indexOf('--stack') + 1];
  if (!args.includes('--stack') || !['java', 'angular'].includes(stack)) {
    console.error('usage: observability.mjs --stack java|angular');
    process.exit(2);
  }
  const result = checkObservability(process.cwd(), stack);
  console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.name}`);
  for (const finding of result.findings) console.error(finding);
  process.exit(result.ok ? 0 : 1);
}
