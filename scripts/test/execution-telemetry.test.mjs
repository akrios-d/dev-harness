import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReport, importCopilotOtel, importNormalizedUsage, recordEvent, startRun } from '../lib/execution-telemetry.mjs';

const rootHarness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function project(t, { ignored = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'harness-telemetry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', root]);
  writeFileSync(join(root, '.gitignore'), ignored ? 'private/\n' : 'node_modules/\n');
  mkdirSync(join(root, 'private/harness-runs'), { recursive: true });
  writeFileSync(join(root, 'private/harness-runs/US-001.json'), JSON.stringify({
    us: 'US-001', repo: 'backend', contractVersion: '1.0.0', checks: [],
  }));
  return root;
}

const recordPath = 'private/harness-runs/US-001.json';
const runId = 'run-001';
const at = (minute, second = 0) => `2026-01-01T00:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.000Z`;
const call = (start, attrs) => ({
  name: 'chat',
  startTime: start,
  attributes: Object.entries(attrs).map(([key, value]) => ({ key, value: { stringValue: String(value) } })),
});

function finishedRun(root) {
  startRun({ root, recordPath, runId, at: at(0) });
  recordEvent({ root, recordPath, runId, kind: 'stage-start', stage: 'implementation', activity: 'impl', at: at(1) });
  recordEvent({ root, recordPath, runId, kind: 'agent-start', stage: 'implementation', agent: 'backend-agent', activity: 'backend', at: at(2) });
  recordEvent({ root, recordPath, runId, kind: 'gate-start', stage: 'gates', gate: 'unit-tests', activity: 'tests', at: at(3) });
  recordEvent({ root, recordPath, runId, kind: 'gate-end', stage: 'gates', gate: 'unit-tests', activity: 'tests', status: 'go', outcome: 'passed', at: at(4) });
  recordEvent({ root, recordPath, runId, kind: 'agent-end', stage: 'implementation', agent: 'backend-agent', activity: 'backend', outcome: 'complete', at: at(5) });
  recordEvent({ root, recordPath, runId, kind: 'stage-end', stage: 'implementation', activity: 'impl', outcome: 'complete', at: at(6) });
  recordEvent({ root, recordPath, runId, kind: 'run-end', at: at(7) });
}

test('writes private telemetry only when git ignores its destination and links it from the run-record', (t) => {
  const root = project(t, { ignored: false });
  assert.throws(() => startRun({ root, recordPath, runId, at: at(0) }), /not ignored by git/);
  assert.equal(existsSync(join(root, 'private/harness-telemetry')), false);

  writeFileSync(join(root, '.gitignore'), 'private/\n');
  const result = startRun({ root, recordPath, runId, at: at(0) });
  assert.equal(result.file, 'private/harness-telemetry/US-001/run-001.json');
  assert.equal(statSync(join(root, 'private/harness-telemetry')).mode & 0o777, 0o700);
  assert.equal(statSync(join(root, 'private/harness-telemetry/US-001')).mode & 0o777, 0o700);
  const record = JSON.parse(readFileSync(join(root, recordPath), 'utf8'));
  assert.deepEqual(record.executionTelemetry.runs[0], {
    runId, file: result.file, status: 'running', usageStatus: 'unavailable', startedAt: at(0), endedAt: null,
  });
  const telemetry = JSON.parse(readFileSync(join(root, result.file), 'utf8'));
  assert.equal(telemetry.usage.status, 'unavailable');
  assert.equal(telemetry.usage.calls.length, 0);
});

test('requires a closed run and associates imported usage only with unique active stage, gate and agent', (t) => {
  const root = project(t);
  finishedRun(root);
  const exportFile = join(root, 'usage.jsonl');
  writeFileSync(exportFile, [
    JSON.stringify(call(at(3, 30), {
      'gen_ai.operation.name': 'chat', 'gen_ai.request.model': 'model-x',
      'gen_ai.usage.input_tokens': '120', 'gen_ai.usage.output_tokens': '24',
    })),
    JSON.stringify(call(at(4, 30), {
      'gen_ai.operation.name': 'chat', 'gen_ai.response.model': 'model-y',
      'gen_ai.usage.output_tokens': '0',
    })),
    JSON.stringify(call(at(8), {
      'gen_ai.operation.name': 'chat', 'gen_ai.request.model': 'outside-run',
      'gen_ai.usage.input_tokens': '900',
    })),
  ].join('\n'));

  const imported = importCopilotOtel({ root, recordPath, runId, file: exportFile, at: at(8) });
  assert.equal(imported.importedCallCount, 2);
  const report = buildReport({ root, recordPath, runId });
  assert.equal(report.usage.status, 'reported');
  assert.equal(report.usage.importedCallCount, 2);
  assert.equal(report.usage.reportedCallCount, 2);
  assert.deepEqual(report.usage.models, ['model-x', 'model-y']);
  assert.equal(report.usage.byStage.find((item) => item.name === 'implementation').calls, 2);
  assert.equal(report.usage.byGate.find((item) => item.name === 'unit-tests').calls, 1);
  assert.equal(report.usage.totals.inputTokens, null, 'a missing input metric is not silently treated as zero');
  assert.equal(report.usage.totals.outputTokens, 24, 'a reported zero remains a real zero in the sum');
  assert.equal(report.gates[0].status, 'go');
  assert.equal(report.gates[0].durationMs, 60000);
  assert.equal(report.stages[0].durationMs, 300000);
  assert.equal(report.agents[0].durationMs, 180000);
  assert.equal(report.durationMs, 420000);
});

test('distinguishes an explicitly reported zero from unavailable usage and estimates only with dated explicit rates', (t) => {
  const root = project(t);
  finishedRun(root);
  const exportFile = join(root, 'zero.json');
  writeFileSync(exportFile, JSON.stringify({
    resourceSpans: [{
      scopeSpans: [{ spans: [{
        name: 'chat', startTimeUnixNano: String(Date.parse(at(3, 30)) * 1e6),
        attributes: [
          { key: 'gen_ai.operation.name', value: { stringValue: 'chat' } },
          { key: 'gen_ai.response.model', value: { stringValue: 'model-x' } },
          { key: 'gen_ai.usage.input_tokens', value: { intValue: 0 } },
          { key: 'gen_ai.usage.output_tokens', value: { intValue: 0 } },
        ],
      }] }],
    }],
  }));
  const tariff = join(root, 'tariff.json');
  writeFileSync(tariff, JSON.stringify({
    currency: 'USD', effectiveDate: '2026-01-01', basis: 'Reported input/output token counters',
    inputPerMillion: 1.5, outputPerMillion: 5,
  }));

  importCopilotOtel({ root, recordPath, runId, file: exportFile, tariff });
  const report = buildReport({ root, recordPath, runId });
  assert.equal(report.usage.totals.inputTokens, 0);
  assert.equal(report.usage.totals.outputTokens, 0);
  assert.deepEqual(report.usage.costEstimate, {
    status: 'estimated', amount: 0, currency: 'USD', effectiveDate: '2026-01-01',
  });
});

test('rejects private or prompt-like notes and never logs full prompts', (t) => {
  const root = project(t);
  startRun({ root, recordPath, runId, at: at(0) });
  const base = { root, recordPath, runId, kind: 'decision', stage: 'model', at: at(1) };
  for (const note of ['https://private.example/path', 'person@example.test', 'token=supersecret', 'number 123456789']) {
    assert.throws(() => recordEvent({ ...base, note }), /must be omitted or redacted/);
  }
  recordEvent({ ...base, note: 'Selected approved contract version' });
  const telemetry = JSON.parse(readFileSync(join(root, 'private/harness-telemetry/US-001/run-001.json'), 'utf8'));
  assert.equal(telemetry.events.at(-1).note, 'Selected approved contract version');
  assert.equal(JSON.stringify(telemetry).includes('full prompt'), false);
});

test('reports unavailable values instead of inferring zero when the platform reports no calls', (t) => {
  const root = project(t);
  finishedRun(root);
  const exportFile = join(root, 'empty.jsonl');
  writeFileSync(exportFile, JSON.stringify({ name: 'invoke_agent', startTime: at(3) }));
  importCopilotOtel({ root, recordPath, runId, file: exportFile });
  const report = buildReport({ root, recordPath, runId });
  assert.equal(report.usage.status, 'unavailable');
  assert.equal(report.usage.importedCallCount, 0);
  assert.equal(report.usage.reportedCallCount, null);
  assert.equal(report.usage.totals.inputTokens, null);
  assert.equal(report.usage.costEstimate.status, 'unavailable');
});

test('imports normalized platform usage only from one session and a closed run window without treating AIU as money', (t) => {
  const root = project(t);
  finishedRun(root);
  const usageFile = join(root, 'normalized.json');
  writeFileSync(usageFile, JSON.stringify({
    source: 'assistant_usage_events',
    records: [
      {
        event_id: 'event-private-1', session_id: 'session-private-1', model: 'model-x',
        input_tokens: 80, output_tokens: 20, cache_read_tokens: 4, cache_write_tokens: 2,
        reasoning_tokens: 0, duration_ms: 750, created_at: at(3, 30), total_nano_aiu: 600,
      },
      {
        event_id: 'event-outside', session_id: 'session-private-1', model: 'model-x',
        input_tokens: 500, output_tokens: 10, created_at: at(8), total_nano_aiu: 90,
      },
    ],
  }));
  importNormalizedUsage({ root, recordPath, runId, file: usageFile });
  const report = buildReport({ root, recordPath, runId });
  assert.equal(report.usage.importedCallCount, 1);
  assert.equal(report.usage.reportedCallCount, 1);
  assert.equal(report.usage.totals.inputTokens, 80);
  assert.equal(report.usage.totals.totalNanoAiu, 600);
  assert.equal(report.usage.totals.reasoningTokens, 0);
  assert.equal(report.usage.totals.reportedDurationMs, 750);
  assert.equal(report.usage.costEstimate.status, 'unavailable');
  const telemetryText = readFileSync(join(root, 'private/harness-telemetry/US-001/run-001.json'), 'utf8');
  assert.equal(telemetryText.includes('session-private-1'), false);
  assert.equal(telemetryText.includes('event-private-1'), false);
});

test('rejects normalized usage from multiple sessions instead of attributing their aggregate to one US', (t) => {
  const root = project(t);
  finishedRun(root);
  const usageFile = join(root, 'mixed.json');
  const rows = ['session-a', 'session-b'].map((session_id, index) => ({
    event_id: `event-${index}`, session_id, model: 'model-x', input_tokens: 1, output_tokens: 1, created_at: at(3, 30),
  }));
  writeFileSync(usageFile, JSON.stringify(rows));
  assert.throws(() => importNormalizedUsage({ root, recordPath, runId, file: usageFile }), /multiple sessions/);
  assert.equal(buildReport({ root, recordPath, runId }).usage.status, 'unavailable');
});

test('CLI reports closed runs with no imported usage as unavailable in JSON and Markdown', (t) => {
  const root = project(t);
  const cli = join(rootHarness, 'scripts/execution-telemetry.mjs');
  const run = (args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(run(['start', '--record', recordPath, '--run', runId]).status, 0);
  assert.equal(run(['event', '--record', recordPath, '--run', runId, '--kind', 'run-end']).status, 0);
  const report = run(['report', '--record', recordPath, '--run', runId, '--format', 'json']);
  assert.equal(report.status, 0, report.stderr);
  const json = JSON.parse(report.stdout);
  assert.equal(json.usage.status, 'unavailable');
  assert.equal(json.usage.costEstimate.status, 'unavailable');
  assert.equal(json.usage.importedCallCount, 0);
  assert.equal(json.usage.reportedCallCount, null);
  chmodSync(join(root, 'private/harness-telemetry'), 0o755);
  chmodSync(join(root, 'private/harness-telemetry/US-001'), 0o755);
  const markdown = run(['report', '--record', recordPath, '--run', runId, '--format', 'markdown']);
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.equal(statSync(join(root, 'private/harness-telemetry')).mode & 0o777, 0o700);
  assert.equal(statSync(join(root, 'private/harness-telemetry/US-001')).mode & 0o777, 0o700);
  assert.match(markdown.stdout, /Platform-reported model calls: unavailable/);
  assert.match(markdown.stdout, /Cost: unavailable/);
});

test('CLI help documents conditional event requirements and rejects missing end outcomes', (t) => {
  const root = project(t);
  const cli = join(rootHarness, 'scripts/execution-telemetry.mjs');
  const run = (args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(run(['start', '--record', recordPath, '--run', runId]).status, 0);
  assert.equal(run(['event', '--record', recordPath, '--run', runId, '--kind', 'stage-start', '--stage', 'build', '--activity', 'build']).status, 0);
  const end = run(['event', '--record', recordPath, '--run', runId, '--kind', 'stage-end', '--stage', 'build', '--activity', 'build']);
  assert.equal(end.status, 1);
  assert.match(end.stderr, /--outcome is required/);
  const help = run(['--help']);
  assert.match(help.stdout, /stage-end, agent-end and gate-end need --outcome/);
});
