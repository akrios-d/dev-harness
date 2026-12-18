import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReport, importCopilotOtel, importDevinLocal, importNormalizedUsage, recordDriverCall, recordEvent, startRun } from '../lib/execution-telemetry.mjs';
import { checkChanges, snapshotChanges } from '../lib/change-guard.mjs';
import { publishDashboard, readBaseline } from '../lib/telemetry-dashboard.mjs';
import { buildTaskLog, runProfile, screenMetrics } from '../lib/telemetry-task-log.mjs';
import { readScopeDecision } from '../lib/telemetry-read-scope.mjs';
import { serveDashboard } from '../lib/telemetry-live.mjs';
import { serveCollector } from '../lib/frontend-telemetry/devin-collector.mjs';
import { hookInterval, readAgentEvents } from '../lib/frontend-telemetry/agent-events.mjs';
import { detectDevin, devinCost, devinRequests } from '../lib/frontend-telemetry/devin-sampling.mjs';

const rootHarness = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function project(t, { ignored = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'harness-telemetry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', root]);
  writeFileSync(join(root, '.gitignore'), ignored ? 'private/\n.harness/\n' : 'node_modules/\n');
  mkdirSync(join(root, 'private/harness-runs'), { recursive: true });
  writeFileSync(join(root, 'private/harness-runs/US-001.json'), JSON.stringify({
    us: 'US-001', repo: 'backend', contractVersion: '1.0.0', checks: [],
  }));
  return root;
}

const recordPath = 'private/harness-runs/US-001.json';
const runId = 'run-001';
const runDir = `.harness/run/${runId}`;
const statePath = `${runDir}/state.json`;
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

test('driver measures dispatch, actual retries, scoped reads, gate diagnostics and human wait', (t) => {
  const root = realpathSync(project(t));
  const common = { root, recordPath, runId };
  startRun({ ...common, at: at(0) });
  const advance = (minute, decision, done, packets) => recordDriverCall({
    ...common, startedAt: at(minute), at: at(minute), decision, done, packets,
  });
  const work = { step: 'gates', role: 'lead' };
  const packet = `${runDir}/packets/sample.md`;
  mkdirSync(dirname(join(root, packet)));
  const original = '## Story\nApproved input.\n';
  writeFileSync(join(root, packet), original);
  const first = advance(1, work, undefined, [packet]);
  writeFileSync(join(root, packet), 'Changed after dispatch.');
  assert.equal(first.type, 'dispatch');
  assert.match(first.dispatches[0].task, /\.1\.md$/);
  assert.equal(advance(2, work).id, first.id);
  assert.throws(() => advance(2, work, 'wrong-id'), /pending action/);
  const read = (path, action = first.id) => readScopeDecision(root, { tool_name: 'view', tool_input: { path } }, runId, action);
  assert.equal(read('.gitignore'), undefined);
  symlinkSync(dirname(root), join(root, 'foreign'));
  assert.equal(read('foreign/outside.md').permissionDecision, 'deny');
  assert.equal(read('../outside.md').permissionDecision, 'deny');
  recordEvent({ ...common, kind: 'gate', gate: 'unit', status: 'fail', exit: 2, stage: 'gates', action: first.id, at: at(2, 30) });
  const second = advance(3, work, first.id);
  assert.equal(read('.gitignore').permissionDecision, 'deny');
  assert.equal(second.dispatches[0].attempt, 2);
  const wait = advance(4, { step: 'approval', role: 'human' }, second.id);
  advance(5, { step: 'delivery', role: 'delivery' }, wait.id);
  mkdirSync(join(root, '.harness/scope.d'));
  writeFileSync(join(root, '.harness/scope.d/US-001.gates'), JSON.stringify({
    role: 'lead', id: 'US-001', step: 'gates', writes: ['src/**', '!src/ignored.js'],
  }));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src/matched.js'), '');
  writeFileSync(join(root, 'src/ignored.js'), '');
  recordEvent({ ...common, kind: 'run-end', outcome: 'PASS', at: at(6) });
  const report = buildReport(common);
  const log = buildTaskLog(report);
  assert.equal(log.header.calls, 5);
  assert.equal(log.header.dispatchActions, 2);
  assert.equal(log.agents[0].tasks.length, 2);
  assert.equal(log.agents[0].gates[0].exit, 2);
  assert.deepEqual(log.agents[0].files.written, ['src/matched.js']);
  assert.equal(log.agents[0].input.perDispatch[0].packet, original.length);
  assert.deepEqual(log.agents[0].input.perDispatch[0].packetBytes, { story: Buffer.byteLength(original) });
  assert.equal(log.inventory.duplicateChars, log.agents[0].input.perDispatch[1].brief);
  assert.equal(log.timeline.find((row) => row.checkId).diagnostic.stage, 'unit');
  assert.equal(log.time.personMs, 60000);
  assert.equal(runProfile(report).metrics.retries, 1);
  assert.equal(runProfile(report).metrics.retryMs, 60000);
  assert.ok(runProfile(report).metrics.chars > 0);
});

test('visual correction rounds compare measured differences without exporting source subjects', (t) => {
  const root = project(t);
  const common = { root, recordPath, runId };
  startRun({ ...common, at: at(0) });
  const visualReport = `${runDir}/visual.json`;
  const write = (referenceSha256, majorDiffs) => writeFileSync(join(root, visualReport), JSON.stringify({
    referenceSha256, screens: [{ id: 'screen', viewport: 'desktop', majorDiffs, axeViolations: [] }],
  }));
  const before = 'a'.repeat(64);
  write(before, ['private-before', 'still-visible']);
  const first = recordDriverCall({ ...common, startedAt: at(1), at: at(1),
    decision: { step: 'correction', role: 'agent' }, visualReport });
  const finish = () => recordDriverCall({ ...common, startedAt: at(2), at: at(2),
    decision: { step: 'approval', role: 'human' }, done: first.id, visualReport });
  write('b'.repeat(64), ['still-visible']);
  assert.throws(finish, /same screens, viewports and reference/);
  write(before, ['still-visible', 'private-after']);
  finish();
  const { rounds } = buildTaskLog(buildReport(common));
  assert.deepEqual(rounds.screen[0], { n: 1, before: 2, after: 2,
    handed: [{ subject: 'item-1', owner: 'agent' }, { subject: 'item-2', owner: 'agent' }],
    held: [], fixed: ['item-1'], added: ['item-3'], strong: [] });
  assert.doesNotMatch(readFileSync(join(root, runDir, 'loop-calls.jsonl'), 'utf8'), /private-before|private-after|still-visible/);
});

test('writes private telemetry only when git ignores its destination and links it from the run-record', (t) => {
  const root = project(t, { ignored: false });
  assert.throws(() => startRun({ root, recordPath, runId, at: at(0) }), /not ignored by git/);
  assert.equal(existsSync(join(root, '.harness')), false);

  writeFileSync(join(root, '.gitignore'), 'private/\n.harness/\n');
  const result = startRun({ root, recordPath, runId, at: at(0) });
  assert.equal(result.file, statePath);
  assert.equal(statSync(join(root, '.harness')).mode & 0o777, 0o700);
  assert.equal(statSync(join(root, runDir)).mode & 0o777, 0o700);
  const record = JSON.parse(readFileSync(join(root, recordPath), 'utf8'));
  assert.deepEqual(record.executionTelemetry.runs[0], {
    runId, file: result.file, status: 'running', startedAt: at(0), endedAt: null,
  });

  const telemetry = JSON.parse(readFileSync(join(root, result.file), 'utf8'));
  assert.equal(telemetry.run, runId);
  assert.equal(telemetry.schemaVersion, undefined);
  assert.equal(telemetry.change, undefined);
  const metadata = JSON.parse(readFileSync(join(root, runDir, 'open-spec.json'), 'utf8'));
  assert.deepEqual(metadata.identity, { change: 'US-001', repo: 'backend', contractVersion: '1.0.0' });
  writeFileSync(join(root, recordPath), JSON.stringify({ ...record, contractVersion: '2.0.0' }));
  assert.throws(() => buildReport({ root, recordPath, runId }), /identity does not match/);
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
  assert.equal(report.usage.byAgent[0].name, 'backend-agent');
  assert.equal(report.usage.byAgent[0].inputTokens, null);
  assert.equal(report.usage.byAgent[0].outputTokens, 24);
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
  assert.deepEqual(report.usage.byAgent[0].costEstimate, report.usage.costEstimate);
  const withoutTariff = buildReport({ root, recordPath, runId, usageFile: exportFile });
  const log = buildTaskLog(report, at(10));
  const native = buildTaskLog(withoutTariff, at(10));
  assert.deepEqual({ ...log.tokens, source: native.tokens.source }, native.tokens);
  assert.deepEqual(runProfile(report).metrics, runProfile(withoutTariff).metrics);
});

test('rejects private or prompt-like notes and never logs full prompts', (t) => {
  const root = project(t);
  startRun({ root, recordPath, runId, at: at(0) });
  const base = { root, recordPath, runId, kind: 'decision', stage: 'model', at: at(1) };
  for (const note of ['https://private.example/path', 'person@example.test', 'token=supersecret', 'number 123456789']) {
    assert.throws(() => recordEvent({ ...base, note }), /must be omitted or redacted/);
  }
  recordEvent({ ...base, note: 'Selected approved contract version' });
  const telemetry = JSON.parse(readFileSync(join(root, statePath), 'utf8'));
  assert.equal(telemetry.driver.log.at(-1).note, 'Selected approved contract version');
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
  const common = { root, recordPath, runId };
  const before = buildTaskLog(buildReport(common), at(10));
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
  assert.deepEqual(buildTaskLog(report, at(10)), before);
  assert.equal(runProfile(report).metrics.tokens, null);
  const telemetryText = readFileSync(join(root, runDir, 'normalized-usage.json'), 'utf8');
  assert.equal(telemetryText.includes('session-private-1'), false);
  assert.equal(telemetryText.includes('event-private-1'), false);
  const native = join(root, 'native.jsonl');
  writeFileSync(native, JSON.stringify({ name: 'chat', startTime: at(4), attributes: {
    'gen_ai.usage.input_tokens': 2, 'gen_ai.usage.output_tokens': 3,
  } }));
  importCopilotOtel({ ...common, file: native });
  assert.equal(buildTaskLog(buildReport(common), at(10)).tokens.total.input, 2);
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
  assert.equal(json.schema, 1);
  assert.deepEqual(json.tokens, { available: false, source: null, dropAt: resolve(realpathSync(root), '.harness/copilot-otel.jsonl') });
  chmodSync(join(root, '.harness'), 0o755);
  chmodSync(join(root, runDir), 0o755);
  const markdown = run(['report', '--record', recordPath, '--run', runId, '--format', 'markdown']);
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.equal(statSync(join(root, '.harness')).mode & 0o777, 0o700);
  assert.equal(statSync(join(root, runDir)).mode & 0o777, 0o700);
  assert.match(markdown.stdout, /Tokens/i);
});

test('frontend launcher reads the default OTEL drop and honors --usage without retaining the raw export', (t) => {
  const root = project(t);
  finishedRun(root);
  const spans = (count) => JSON.stringify(call(at(2, 1), {
    'gen_ai.usage.input_tokens': count, 'gen_ai.usage.output_tokens': 1,
    'gen_ai.conversation.id': 'private-session',
  }));
  writeFileSync(join(root, '.harness/copilot-otel.jsonl'), spans(20), { mode: 0o600 });
  const execute = (...args) => {
    const result = spawnSync(process.execPath, [join(rootHarness, '.harness/harness.mjs'), 'task-log', ...args], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(join(root, runDir, 'resume-task-log.json'), 'utf8');
  };
  const automatic = execute();
  assert.equal(JSON.parse(automatic).tokens.total.input, 20);
  assert.equal(JSON.parse(automatic).tokens.source, '.harness/copilot-otel.jsonl');
  writeFileSync(join(root, 'otlp.json'), spans(40));
  const explicit = execute('--run', runId, '--usage', 'otlp.json');
  assert.equal(JSON.parse(explicit).tokens.total.input, 40);
  assert.equal(JSON.parse(explicit).tokens.source, 'otlp.json');
  assert.doesNotMatch(explicit, /private-session/);
  assert.match(readFileSync(join(root, runDir, 'resume-task-log.md'), 'utf8'), /\.harness\/run\/run-001\/resume-task-log\.json/);
});

test('loopback Devin OTLP accepts selected sessions and persists only sanitized usage', async (t) => {
  const root = project(t);
  startRun({ root, recordPath, runId, at: at(0) });
  const { server, url } = await serveCollector(root, statePath, '0', ['private-session']);
  t.after(() => new Promise((done) => server.close(done)));
  const request = (session) => ({
    eventName: 'api_request', timeUnixNano: `${Date.parse(at(1))}000000`, body: { stringValue: 'private-content' },
    attributes: [
      { key: 'session.id', value: { stringValue: session } },
      { key: 'request.id', value: { stringValue: 'private-req' } },
      { key: 'input_tokens', value: { intValue: '12' } },
      { key: 'output_tokens', value: { intValue: '3' } },
    ],
  });

  test('subagent hooks time a matching dispatch without retaining raw IDs', (t) => {
    const root = project(t);
    startRun({ root, recordPath, runId, at: at(0) });
    for (const [kind, timestamp] of [['start', at(1)], ['stop', at(2)]]) {
      const result = spawnSync(process.execPath, [join(rootHarness, '.harness/harness.mjs'), 'hook', `agent-${kind}`], {
        cwd: root, encoding: 'utf8', input: JSON.stringify({
          timestamp, agentName: 'worker', agentId: 'private-agent-id', sessionId: 'private-session-id',
        }),
      });
      assert.equal(result.status, 0, result.stderr);
    }
    const rows = readAgentEvents(root, runDir);
    assert.equal(rows.length, 2);
    assert.doesNotMatch(JSON.stringify(rows), /private-/);
    assert.deepEqual(hookInterval(rows, 'worker', at(0), at(3)), { at: at(1), ms: 60000 });
    assert.equal(hookInterval([...rows, rows[0]], 'worker', at(0), at(3)), null);
  });

  test('local Devin discovery is project scoped and counter deltas are separate', (t) => {
    const Database = process.getBuiltinModule?.('node:sqlite')?.DatabaseSync;
    if (!Database) return t.skip('requires Node SQLite');
    const root = project(t);
    const file = join(root, 'sessions.db');
    const db = new Database(file);
    t.after(() => db.close());
    db.exec(`
      CREATE TABLE sessions (id TEXT PRIMARY KEY, working_directory TEXT, last_activity_at INTEGER, metadata TEXT);
      CREATE TABLE message_nodes (row_id INTEGER PRIMARY KEY, session_id TEXT, chat_message TEXT);
    `);
    const insert = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)');
    insert.run('private-session', root, Date.now(), JSON.stringify({ total_acu_cost: 3, total_credit_cost: 8 }));
    insert.run('other-session', dirname(root), Date.now(), '{}');
    const before = detectDevin(root, null, file);
    assert.equal(before.status, 'connected');
    assert.doesNotMatch(JSON.stringify(before.samples), /private-session/);
    db.prepare('UPDATE sessions SET metadata = ? WHERE id = ?').run(
      JSON.stringify({ total_acu_cost: 5, total_credit_cost: 9 }), 'private-session');
    db.prepare('INSERT INTO message_nodes (session_id, chat_message) VALUES (?, ?)').run('private-session', JSON.stringify({
      content: 'private-content',
      metadata: { request_id: 'private-request', started_generation_at: at(1),
        metrics: { context_input_tokens: 30, output_tokens: 7 } },
    }));
    const after = detectDevin(root, before.samples, file);
    assert.deepEqual(devinCost([{ devinAfter: before.samples }, { devinAfter: after.samples }]), { acu: 2, credits: 1, partial: true });
    const requests = devinRequests(after, before.samples, Date.parse(at(0)));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].attributes['gen_ai.usage.input_tokens'], 30);
    assert.doesNotMatch(JSON.stringify(requests), /private-/);
    assert.deepEqual(devinRequests(after, after.samples, Date.parse(at(0))), []);
    const common = { root, recordPath, runId };
    startRun({ ...common, at: at(0) });
    const stateBefore = readFileSync(join(root, statePath));
    const probeDevin = () => ({ status: after.status, samples: after.samples, requests });
    assert.equal(buildTaskLog(buildReport({ ...common, probeDevin })).tokens.total.input, 30);
    assert.deepEqual(readFileSync(join(root, statePath)), stateBefore);
    recordEvent({ ...common, at: at(2), kind: 'run-end', outcome: 'PASS' });
    assert.equal(buildTaskLog(buildReport({ ...common, probeDevin })).tokens.available, false);
  });
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ resourceLogs: [{ scopeLogs: [{ logRecords: [request('private-session'), request('different')] }] }] }),
  });
  assert.equal(response.status, 200);
  const file = join(root, runDir, 'devin-usage.jsonl');
  assert.doesNotMatch(readFileSync(file, 'utf8'), /private-|different/);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(buildReport({ root, runId }).usage.totals.inputTokens, 12);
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

test('keeps overlapping agent intervals unassigned and does not report zero calls for uncovered agents', (t) => {
  const root = project(t);
  const common = { root, recordPath, runId };
  startRun({ ...common, at: at(0) });
  for (const [kind, timestamp] of [['agent-start', at(1)], ['agent-end', at(3)]]) {
    for (const activity of ['one', 'two']) {
      recordEvent({ ...common, kind, at: timestamp, stage: 'build', agent: 'backend', activity, outcome: 'complete' });
    }
  }
  recordEvent({ ...common, kind: 'run-end', at: at(4) });
  const file = join(root, 'usage.json');
  writeFileSync(file, JSON.stringify(call(at(2), { 'gen_ai.agent.name': 'backend', 'gen_ai.usage.output_tokens': 0 })));
  importCopilotOtel({ ...common, file });
  const { byAgent } = buildReport(common).usage;
  assert.deepEqual(byAgent.map(({ name, calls, outputTokens }) => [name, calls, outputTokens]), [
    ['backend', null, null], ['unassigned', 1, 0],
  ]);
});

test('Copilot ingestion deduplicates native spans and exports operations without trace identifiers', (t) => {
  const root = project(t);
  const common = { root, recordPath, runId };
  startRun({ ...common, at: at(0) });
  recordEvent({ ...common, kind: 'run-end', at: at(5), outcome: 'PASS' });
  const file = join(root, 'usage.json');
  const chat = { ...call(at(2), { 'gen_ai.usage.input_tokens': 9, 'gen_ai.usage.output_tokens': 2 }),
    spanId: 'private-chat', parentSpanId: 'private-parent', traceId: 'private-trace' };
  writeFileSync(file, JSON.stringify([
    { name: 'invoke_agent', startTime: at(1), traceId: 'private-trace', spanId: 'private-parent',
      attributes: { 'gen_ai.agent.name': 'backend', 'harness.run.id': runId } },
    chat, chat,
    { name: 'execute_tool', startTime: at(3), endTime: at(3, 1), traceId: 'private-trace', parentSpanId: 'private-parent',
      attributes: { 'gen_ai.tool.name': 'read_file' } },
    { ...chat, traceId: 'unrelated-trace', spanId: 'unrelated-span', runId: 'another-run' },
  ]));
  assert.equal(importCopilotOtel({ ...common, file }).importedCallCount, 1);
  const report = buildReport(common);
  assert.equal(report.usage.byAgent[0].name, 'backend');
  const files = publishDashboard(root, report);
  const json = readFileSync(join(root, files['resume-task-log.json']), 'utf8');
  assert.doesNotMatch(json, /private-(chat|parent|trace)/);
  assert.deepEqual(JSON.parse(json).operations.map(({ kind, name, parentIndex, ms }) => [kind, name, parentIndex, ms]), [
    ['invocation', 'backend', null, 0], ['tool', 'read_file', 0, 1000],
  ]);
});

test('publishes all ten measured metrics and attributes retries only to their task', (t) => {
  const root = project(t);
  const common = { root, recordPath, runId };
  const event = (kind, timestamp, fields = {}) => recordEvent({ ...common, kind, at: timestamp, stage: 'build', ...fields });
  const agent = { agent: 'backend' };
  startRun({ ...common, at: at(0) });
  event('agent-start', at(1), { ...agent, activity: 'first', task: 'orders:implement', attempt: 1,
    'brief-chars': 10, 'packet-chars': 20, 'task-chars': 30 });
  event('agent-end', at(2), { ...agent, activity: 'first', outcome: 'FAIL' });
  event('agent-start', at(3), { ...agent, activity: 'retry', task: 'orders:implement', attempt: 2,
    'brief-chars': 10, 'packet-chars': 25, 'task-chars': 35 });
  event('pipeline-start', at(3, 10), { activity: 'verification' });
  event('person-start', at(3, 20), { activity: 'review' });
  event('person-end', at(3, 30), { activity: 'review' });
  event('pipeline-end', at(3, 40), { activity: 'verification' });
  event('agent-end', at(4), { ...agent, activity: 'retry', outcome: 'complete' });
  event('run-end', at(5), { outcome: 'PASS' });
  const usage = join(root, 'usage.json');
  writeFileSync(usage, JSON.stringify([
    call(at(1, 30), { 'gen_ai.usage.input_tokens': 100, 'gen_ai.usage.output_tokens': 10,
      'harness.context.tokens': 150, 'harness.context.fixed_tokens': 15 }),
    call(at(3, 30), { 'gen_ai.usage.input_tokens': 130, 'gen_ai.usage.output_tokens': 20,
      'harness.context.tokens': 200, 'harness.context.fixed_tokens': 20 }),
  ]));
  importCopilotOtel({ ...common, file: usage });
  const report = buildReport(common);
  const metrics = { wallMs: 300000, tokens: 260, retries: 1, chars: 130, waitMs: 10000, retryMs: 60000,
    errors: 1, peak: 200, retryTokens: 150, fixed: 35 };
  const { metrics: measuredMetrics, times } = runProfile(report);
  assert.deepEqual(measuredMetrics, metrics);
  assert.deepEqual(times, {
    'Decision wait': 10000, 'Dependency wait': 0, Tools: 0, QA: 20000, 'Agent window': 90000, Driver: 0, Unattributed: 180000,
  });
  assert.deepEqual(screenMetrics(report), [{ screen: 'orders', metrics: { ...metrics, wallMs: 180000, waitMs: 0 } }]);
  const files = publishDashboard(root, report);
  assert.deepEqual(readBaseline(join(root, files['metrics.zip'])).metrics, metrics);
  const card = JSON.parse(readFileSync(join(root, files['card.json']), 'utf8'));
  assert.deepEqual(card, { run: runId, start: at(0), status: 'PASS', wallMs: 300000, tokens: 260, metrics,
    closed: true, signals: [
      { label: 'agent \u00b7 backend', errors: 1, retries: 1, ms: 120000, samples: 2 },
      { label: 'pipeline \u00b7 verification', errors: 0, retries: 0, ms: 30000, samples: 1 },
    ] });
  const log = JSON.parse(readFileSync(join(root, files['resume-task-log.json']), 'utf8'));
  assert.deepEqual(log.agents[0].tasks.map(({ taskId, attempt }) => [taskId, attempt]), [['orders:implement', 1], ['orders:implement', 2]]);
});

test('publishes private task logs, offline history and a numeric-only baseline without imported advisories', (t) => {
  const root = project(t);
  const record = { change: 'sample-change', repo: 'backend', contractVersion: '1.0.0' };
  writeFileSync(join(root, recordPath), JSON.stringify(record));
  const cli = join(rootHarness, 'scripts/execution-telemetry.mjs');
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const common = { root, recordPath, runId };
  startRun({ ...common, at: at(0), benchmark: 'sample' });
  snapshotChanges({ root, record, runId });
  assert.equal(checkChanges({ root, record, runId }).status, 'clear');
  recordEvent({ ...common, kind: 'run-end', at: at(5), outcome: 'PASS' });
  const later = { ...common, runId: 'later' };
  startRun({ ...later, at: at(6), benchmark: 'sample' });
  recordEvent({ ...later, kind: 'correction', stage: 'build', outcome: 'retry', cycle: 1, at: at(7) });
  recordEvent({ ...later, kind: 'gate', stage: 'gates', gate: 'unit', status: 'no-go', at: at(8) });
  recordEvent({ ...later, kind: 'decision', stage: 'build', note: '=1+1 <script> "sample"', at: at(9) });
  recordEvent({ ...later, kind: 'run-end', outcome: 'FAIL', at: at(12) });
  startRun({ ...common, runId: 'legacy-outcome', at: at(13), benchmark: 'other' });
  recordEvent({ ...common, runId: 'legacy-outcome', kind: 'run-end', at: at(14) });
  const compare = (...args) => run('compare', '--record', recordPath, '--run', 'later', '--format', 'json', ...args);
  const comparison = compare('--against', runId);
  assert.equal(comparison.lostPass, true);
  assert.deepEqual(comparison.rows.filter((row) => row.regressed).map((row) => row.key), ['wallMs', 'errors']);
  assert.equal(compare('--against', 'legacy-outcome').compatible, false);
  assert.equal(comparison.rows.some((row) => row.key === 'inputTokens'), false);

  const log = run('task-log', '--record', recordPath, '--run', 'later');
  assert.match(readFileSync(join(root, log['resume-task-log.md']), 'utf8'), /## Timeline/);
  const taskLog = JSON.parse(readFileSync(join(root, log['resume-task-log.json']), 'utf8'));
  assert.equal(taskLog.schema, 1);
  assert.equal(taskLog.run, 'later');
  assert.equal(taskLog.change, undefined);
  const history = run('history');
  const html = readFileSync(join(root, history['index.html']), 'utf8');
  assert.ok(html.includes('Harness Insights'));
  assert.ok(html.includes('"run":"later"') && html.includes('"status":"FAIL"'));
  assert.ok(/"path":"\d{4}-\d\d-\d\d\/\d\d-\d\d-\d\d-[a-f0-9]{12}"/.test(html));
  const dashboard = run('dashboard', '--record', recordPath, '--run', 'later');
  assert.match(dashboard['index.html'], /^\.harness\/runs\//);
  assert.equal(JSON.parse(readFileSync(join(root, dashboard['card.json']), 'utf8')).run, 'later');
  assert.doesNotMatch(readFileSync(join(root, dashboard['index.html']), 'utf8'), /1\+1|<script> "sample"/);
  assert.equal(readFileSync(join(root, dashboard['timeline.csv']), 'utf8'), [
    'time,kind,name,ms,status',
    `"${at(9)}","person","build","","ok"`,
    `"${at(8)}","check","unit","","error"`,
    `"${at(7)}","driver","build","","ok"`,
  ].join('\r\n'));
  const zip = join(root, runDir, 'metrics.zip');
  const baseline = readBaseline(zip);
  assert.equal(baseline.metrics.tokens, undefined);
  assert.equal(baseline.metrics.wallMs, 300000);
  assert.doesNotMatch(readFileSync(zip).toString('utf8'), /sample-change|US-001|R[eE][Pp][Oo]|PASS/);
  const imported = compare('--baseline', zip);
  assert.equal(imported.importedBaseline, true);
  assert.equal(imported.lostPass, false);
  assert.equal(imported.rows.some((row) => row.regressed), false);
  for (const path of Object.values(dashboard)) {
    assert.equal(statSync(join(root, path)).mode & 0o777, 0o600);
  }
  assert.equal(statSync(join(root, '.harness/run/later')).mode & 0o777, 0o700);
  const valid = readFileSync(zip);
  valid[valid.length - 1] ^= 1;
  const invalid = join(root, 'private/invalid.zip');
  writeFileSync(invalid, valid);
  assert.throws(() => readBaseline(invalid), /Invalid summary/);
});

test('reads native loop calls, task files and visual inventory without copying prompt text or opening a gate', (t) => {
  const root = project(t);
  const common = { root, recordPath, runId };
  startRun({ ...common, at: at(0) });
  const dir = join(root, runDir);
  for (const path of ['tasks', 'briefs', 'packets']) mkdirSync(join(dir, path));
  mkdirSync(join(root, '.harness/specs/orders'), { recursive: true });
  const taskText = 'read briefs/developer.md\nfix (attempt 2)\nfailed: private diagnosis';
  writeFileSync(join(dir, 'tasks/orders.implement.2.md'), taskText);
  writeFileSync(join(dir, 'briefs/developer.md'), 'private brief');
  writeFileSync(join(dir, 'packets/orders.md'), 'private packet');
  writeFileSync(join(root, '.harness/catalog.json'), JSON.stringify({ components: [{ selector: 'widget-a' }] }));
  writeFileSync(join(root, '.harness/specs/orders/spec.json'), JSON.stringify({ components: [{ selector: 'widget-a' }] }));
  writeFileSync(join(dir, 'loop-calls.jsonl'), [
    { startedAt: at(0), at: at(1), action: { id: 'action-1', type: 'dispatch' }, dispatches: [
      { taskId: 'orders:implement', role: 'backend', attempt: 2, task: `${runDir}/tasks/orders.implement.2.md`, read: [`${runDir}/packets/orders.md`] },
    ] },
    { startedAt: at(2), at: at(2), done: 'action-1', action: { type: 'end' } },
  ].map((row) => JSON.stringify(row)).join('\n'));
  recordEvent({ ...common, kind: 'run-end', at: at(3), outcome: 'PASS' });
  const stateFile = join(root, statePath);
  const state = JSON.parse(readFileSync(stateFile, 'utf8'));
  state.driver.rounds = { orders: [{ n: 1, before: 2, after: 1, handed: [{ subject: 'private visual subject', owner: 'backend' }],
    held: [], fixed: ['private visual subject'], added: [] }] };
  writeFileSync(stateFile, JSON.stringify(state));
  const exported = publishDashboard(root, buildReport(common));
  const text = readFileSync(join(root, exported['resume-task-log.json']), 'utf8');
  const log = JSON.parse(text);
  assert.equal(log.header.calls, 2);
  assert.equal(log.header.dispatchActions, 1);
  assert.equal(log.timeline[0].input.total, taskText.length + 'private brief'.length + 'private packet'.length);
  assert.equal(log.fixCycles[0].closed, null);
  assert.deepEqual(log.rounds.orders[0].fixed, ['item-1']);
  assert.equal(log.inventory.components.DesignSystem, 1);
  assert.ok(log.inventory.skills.length);
  assert.doesNotMatch(text, /private diagnosis|private brief|private packet|private visual subject|widget-a/);
  assert.deepEqual(buildReport(common).gates, []);
});

test('live dashboard offers the private snapshot on a random loopback URL', async (t) => {
  const root = project(t);
  const common = { root, recordPath, runId };
  startRun(common);
  const { server, url } = await serveDashboard(common);
  t.after(() => server.close());
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]{36}\/$/);
  assert.equal((await fetch(new URL('/', url))).status, 404);
  const page = await fetch(url);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.match(await page.text(), /EventSource\('events'\)/);
  const response = await fetch(new URL('events', url));
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const reader = response.body.getReader();
  const { value } = await reader.read();
  await reader.cancel();
  assert.match(Buffer.from(value).toString('utf8'), /"run":"run-001"/);
});

test('rejects tracked run records and symlinked dashboard output', (t) => {
  const root = project(t);
  const common = { root, recordPath, runId };
  execFileSync('git', ['-C', root, 'add', '-f', '--', recordPath]);
  assert.throws(() => startRun(common), /not ignored by git/);
  execFileSync('git', ['-C', root, 'rm', '-q', '--cached', '-f', '--', recordPath]);
  const { file } = startRun(common);
  const target = dirname(join(root, file));
  const outside = join(root, 'outside.html');
  symlinkSync(outside, join(target, 'metrics.zip'));
  const result = spawnSync(process.execPath, [join(rootHarness, 'scripts/execution-telemetry.mjs'),
    'dashboard', '--record', recordPath, '--run', runId], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /symlink/);
  assert.equal(existsSync(outside), false);
});

test('observes gate runner failures without changing its result or persisting arguments', (t) => {
  const root = project(t);
  const common = { root, recordPath, runId };
  const { activityFile } = startRun(common);
  const result = spawnSync(process.execPath, [join(rootHarness, 'gates/run.mjs'), '--stack', 'do-not-log-this'], {
    cwd: root, env: { ...process.env, HARNESS_ACTIVITY: activityFile }, encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  recordEvent({ ...common, kind: 'run-end' });
  const { events, gates } = buildReport(common);
  assert.deepEqual(events.filter((event) => event.kind.startsWith('observed-')).map((event) => [event.kind, event.activity, event.status]), [
    ['observed-start', 'run', null], ['observed-end', 'run', 'error'],
  ]);
  assert.equal(gates.length, 0, 'observed command exit does not create gate evidence');
  const sink = join(root, activityFile);
  assert.equal(statSync(sink).mode & 0o777, 0o600);
  assert.doesNotMatch(readFileSync(sink, 'utf8'), /do-not-log-this/);
  const { 'activity.jsonl': archived } = publishDashboard(root, buildReport(common));
  assert.equal(readFileSync(join(root, archived), 'utf8'), readFileSync(sink, 'utf8'));
});

test('imports only in-window Devin request metrics, deduplicated without retaining identifiers or prompt text', {
  skip: !process.getBuiltinModule?.('node:sqlite'),
}, (t) => {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const root = project(t);
  finishedRun(root);
  const file = join(root, 'local.db');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE message_nodes (row_id INTEGER PRIMARY KEY, session_id TEXT, chat_message TEXT)');
  const insert = db.prepare('INSERT INTO message_nodes (session_id, chat_message) VALUES (?, ?)');
  const add = (request_id, started_generation_at, metrics, session = 'private-session') => insert.run(session, JSON.stringify({
    content: 'private-prompt', metadata: { request_id, started_generation_at, generation_model: 'sample-model', metrics },
  }));
  add('private-request', at(3), {});
  add('private-request', at(3), { context_input_tokens: 8, output_tokens: 0 });
  add('private-request', at(3), {});
  add('outside-window', at(8), { context_input_tokens: 100 });
  add('another-request', at(3), { context_input_tokens: 100 }, 'other-session');
  db.close();
  const before = readFileSync(file);
  const common = { root, recordPath, runId };
  importDevinLocal({ ...common, file, session: 'private-session' });
  const report = buildReport(common);
  assert.equal(report.usage.source, 'devin-local');
  assert.equal(report.usage.byAgent[0].inputTokens, 8);
  assert.equal(report.usage.byAgent[0].outputTokens, 0);
  assert.equal(report.usage.byAgent[0].cacheReadTokens, null);
  assert.equal(report.usage.byAgent[0].totalNanoAiu, null);
  assert.equal(report.usage.importedCallCount, 1);
  assert.deepEqual(readFileSync(file), before);
  assert.doesNotMatch(readFileSync(join(root, report.file), 'utf8'), /private-prompt|private-session|private-request|local\.db/);
});
