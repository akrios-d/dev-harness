import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkObservability, checkObservabilityEvidence } from '../observability.mjs';

const harness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const java = {
  'pom.xml': '<project><dependencies>' + ['spring-boot-starter-actuator', 'micrometer-registry-otlp',
    'spring-boot-starter-opentelemetry'].map((id) => `<dependency><artifactId>${id}</artifactId></dependency>`).join('') + '</dependencies></project>',
  'src/main/resources/application.yaml': `
management:
  endpoints:
    web:
      exposure:
        include: health,info,metrics
  endpoint:
    health:
      probes:
        enabled: true
  tracing:
    propagation:
      type: w3c
    sampling:
      probability: 0.1
  opentelemetry:
    tracing:
      export:
        otlp:
          endpoint: http://localhost:4318/v1/traces
  otlp:
    metrics:
      export:
        url: http://localhost:4318/v1/metrics
logging:
  structured:
    format:
      console: logstash
`,
};
const angular = {
  'src/observability.ts': `
const interceptor: HttpInterceptorFn = () => ({ 'X-Correlation-ID': id, 'traceparent': context });
class CentralErrors implements ErrorHandler { handleError() {} }
const providers = [withInterceptors([interceptor]), { provide: ErrorHandler, useClass: CentralErrors }];
onCLS(report); onINP(report); onLCP(report);
`,
};
function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'observability-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

test('Java requires runtime Actuator, Micrometer and OTel, not comments/managed/test/plugin dependencies', (t) => {
  assert.equal(checkObservability(project(t, java), 'java').ok, true);
  for (const id of ['spring-boot-starter-actuator', 'micrometer-registry-otlp', 'spring-boot-starter-opentelemetry']) {
    const dependency = `<dependency><artifactId>${id}</artifactId></dependency>`;
    for (const replacement of ['', `<!-- ${dependency} -->`, `<dependencyManagement>${dependency}</dependencyManagement>`,
      `<build>${dependency}</build>`, `<profiles>${dependency}</profiles>`,
      dependency.replace('</dependency>', '<scope>test</scope></dependency>')]) {
      const root = project(t, { ...java, 'pom.xml': java['pom.xml'].replace(dependency, replacement) });
      assert.equal(checkObservability(root, 'java').ok, false, `${id}: ${replacement}`);
    }
  }
});

test('Java checks conventional YAML observability values; unrelated keys and comments cannot satisfy it', (t) => {
  const source = java['src/main/resources/application.yaml'];
  for (const [before, after] of [['include: health,info,metrics', 'include: health'], ['enabled: true', 'enabled: false'],
    ['type: w3c', 'type: b3'], ['probability: 0.1', '# probability: 0.1'],
    ['endpoint: http://localhost:4318/v1/traces', 'url: elsewhere'],
    ['url: http://localhost:4318/v1/metrics', '# url: elsewhere'], ['console: logstash', 'console: plain']]) {
    assert.equal(checkObservability(project(t, { ...java, 'src/main/resources/application.yaml': source.replace(before, after) }), 'java').ok, false, before);
  }
  const root = project(t, { 'pom.xml': java['pom.xml'], 'src/test/resources/application.yaml': source });
  assert.equal(checkObservability(root, 'java').ok, false);
});

test('Angular requires interceptor, ErrorHandler registration and basic vitals outside tests/comments', (t) => {
  assert.equal(checkObservability(project(t, angular), 'angular').ok, true);
  const code = angular['src/observability.ts'];
  for (const before of ["'X-Correlation-ID'", "'traceparent'", 'implements ErrorHandler', 'provide: ErrorHandler',
    'withInterceptors([interceptor])', 'onCLS(report)', 'onINP(report)', 'onLCP(report)']) {
    assert.equal(checkObservability(project(t, { 'src/observability.ts': code.replace(before, '') }), 'angular').ok, false, before);
  }
  assert.equal(checkObservability(project(t, { 'src/observability.spec.ts': code, 'src/comments.ts': `/* ${code} */` }), 'angular').ok, false);
});

test('observability evidence fails closed for both stacks', () => {
  const good = { status: 'go', evidence: 'node observability.mjs --stack java: PASS, log',
    signals: 'runtime probes, traceparent and business metric checked', privacy: 'allowlisted events inspected' };
  assert.equal(checkObservabilityEvidence({ observability: good }).ok, true);
  for (const status of ['pending', 'no-go', 'not-applicable']) {
    assert.equal(checkObservabilityEvidence({ observability: { ...good, status } }).ok, false);
  }
  assert.equal(checkObservabilityEvidence({}).ok, false);
  for (const key of ['evidence', 'signals', 'privacy']) {
    for (const value of ['', ' ', '<placeholder>']) {
      assert.equal(checkObservabilityEvidence({ observability: { ...good, [key]: value } }).ok, false);
    }
  }
});

test('CLI validates its stack and reports actual findings; both runnable layouts pass', (t) => {
  const cli = join(harness, 'gates/observability.mjs');
  const root = project(t, {});
  assert.equal(spawnSync(process.execPath, [cli], { cwd: root }).status, 2);
  assert.equal(spawnSync(process.execPath, [cli, '--stack', 'other'], { cwd: root }).status, 2);
  assert.equal(spawnSync(process.execPath, [cli, '--stack', 'java'], { cwd: root }).status, 1);
  for (const layout of ['examples', 'examples/two-repo']) {
    for (const [repo, stack] of [['backend', 'java'], ['frontend', 'angular']]) {
      const result = spawnSync(process.execPath, [cli, '--stack', stack], { cwd: join(harness, layout, repo), encoding: 'utf8' });
      assert.equal(result.status, 0, result.stdout + result.stderr);
    }
  }
  assert.equal(JSON.parse(readFileSync(join(harness, 'core/templates/run-record.json'))).observability.status, 'pending');
});
