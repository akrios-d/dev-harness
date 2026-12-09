import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSpringConfigYaml, checkSpringConfigYamlEvidence } from '../spring-config-yaml.mjs';

const harness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'spring-yaml-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  spawnSync('git', ['init', '-q', root]);
  writeFileSync(join(root, '.gitignore'), 'target/\nprivate/\napplication-private.yaml\n');
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

test('rejects application properties and yml in main/test resources, profiles and nested modules', (t) => {
  const files = [
    'src/main/resources/application.properties',
    'src/test/resources/application-test.properties',
    'src/main/resources/config/application-local.properties',
    'orders/src/main/resources/application-prod.properties',
    'orders/src/test/resources/nested/application-integration.yml',
    'src/main/resources/application.yml',
    'src/main/resources/applicationCustom.properties',
  ];
  const result = checkSpringConfigYaml(project(t, Object.fromEntries(files.map((file) => [file, 'server.port=8089']))));
  assert.equal(result.ok, false);
  assert.equal(result.findings.length, files.length);
  for (const file of files) assert.ok(result.findings.some((finding) => finding.startsWith(file)), file);
});

test('allows YAML profiles/tests and unrelated property files; ignores build output', (t) => {
  const root = project(t, {
    'src/main/resources/application.yaml': 'server:\n  port: 8089\n',
    'src/test/resources/application-test.yaml': 'server:\n  port: 0\n',
    'orders/src/main/resources/application-local.yaml': 'spring:\n  application:\n    name: orders\n',
    'src/main/resources/messages.properties': 'title=Title',
    'src/main/java/application.properties': 'fixture',
    'docs/application.properties': 'documentation',
    'target/classes/application.properties': 'build output',
    'orders/target/test-classes/application-test.properties': 'build output',
  });
  assert.equal(checkSpringConfigYaml(root).ok, true);
  assert.equal(checkSpringConfigYaml(project(t, {})).ok, true);
});

test('evidence rejects missing/failing/pending/not-applicable statuses and missing log', () => {
  const good = { status: 'go', evidence: 'node gates/spring-config-yaml.mjs: PASS, log' };
  assert.equal(checkSpringConfigYamlEvidence({ springConfigYaml: good }).ok, true);
  for (const entry of [undefined, {}, { ...good, status: 'no-go' }, { ...good, status: 'pending' },
    { ...good, status: 'not-applicable' }, { ...good, evidence: ' ' }, { ...good, evidence: '<log>' }]) {
    assert.equal(checkSpringConfigYamlEvidence({ springConfigYaml: entry }).ok, false);
  }
});

test('CLI and Java runner fail forbidden files or missing evidence in both contract modes', (t) => {
  const root = project(t, {
    'src/main/resources/application.yaml': readFileSync(join(harness, 'examples/two-repo/backend/src/main/resources/application.yaml'), 'utf8'),
    'openapi/example.yaml': 'openapi: 3.0.3',
    'pom.xml': readFileSync(join(harness, 'examples/two-repo/backend/pom.xml'), 'utf8'),
    'mvnw': '#!/bin/sh\nexit 0\n',
  });
  chmodSync(join(root, 'mvnw'), 0o755);
  const cli = () => spawnSync(process.execPath, [join(harness, 'gates/spring-config-yaml.mjs')], { cwd: root, encoding: 'utf8' });
  assert.equal(cli().status, 0);
  const record = {
    codingGuidelines: { assumptions: [], successCriteria: ['YAML configuration'], scopeReview: 'configuration only', unverified: [] },
    checks: [{ command: 'spring-config-yaml', status: 'go', evidence: 'log' }],
    acCoverage: { 'AC-01': { status: 'go', tests: ['configuration'] } },
    securityReview: { mode: 'diff', scope: 'configuration change', stack: 'Java', report: 'report reference', verdict: 'APPROVE',
      counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, findings: [], checkedWithNoFindings: [], notChecked: [] },
    springConfigYaml: { status: 'go', evidence: 'spring-config-yaml: PASS' },
    testing: { status: 'go', command: 'npm test', result: '3 passed', coverage: { happy: 'AC-01', validation: 'N/A: none', error: 'AC-02' } },
    observability: { status: 'go', evidence: 'observability: PASS log', signals: 'runtime checks log', privacy: 'payload inspection log' },
    sensitiveIntegrations: { status: 'go', evidence: 'sensitive-data PASS log; generic ports/mocks/private ignores verified' },
  };
  const run = (mode) => spawnSync(process.execPath, [join(harness, 'gates/run.mjs'),
    '--stack', 'java', '--contracts-mode', mode, '--record', 'run.json'], { cwd: root, encoding: 'utf8' });
  for (const mode of ['repo', 'backend']) {
    writeFileSync(join(root, 'run.json'), JSON.stringify(record));
    const result = run(mode);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /PASS spring-config-yaml-evidence/);
    writeFileSync(join(root, 'run.json'), JSON.stringify({ ...record, sensitiveIntegrations: undefined }));
    const missingSensitive = run(mode);
    assert.equal(missingSensitive.status, 1);
    assert.match(missingSensitive.stdout, /FAIL sensitive-integrations-evidence/);
    writeFileSync(join(root, 'run.json'), JSON.stringify({ ...record, observability: undefined }));
    const missingObservability = run(mode);
    assert.equal(missingObservability.status, 1);
    assert.match(missingObservability.stdout, /FAIL observability-evidence/);
    writeFileSync(join(root, 'run.json'), JSON.stringify({ ...record, springConfigYaml: undefined }));
    const missing = run(mode);
    assert.equal(missing.status, 1, missing.stdout + missing.stderr);
    assert.match(missing.stdout, /FAIL spring-config-yaml-evidence/);
  }
  writeFileSync(join(root, 'run.json'), JSON.stringify(record));
  mkdirSync(join(root, 'src/test/resources'), { recursive: true });
  writeFileSync(join(root, 'src/test/resources/application-test.properties'), '');
  assert.equal(cli().status, 1);
  const bad = run('repo');
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /FAIL spring-config-yaml\n/);
});
