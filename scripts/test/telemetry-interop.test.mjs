import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readBaseline } from '../lib/telemetry-dashboard.mjs';
import { compareReports } from '../lib/telemetry-insights.mjs';
import { buildTaskLog, eventCsv, renderTaskLog, serializeTaskLog } from '../lib/telemetry-task-log.mjs';
import { metricsZip, parseMetricsZip } from '../lib/telemetry-zip.mjs';
import { compare, profile } from '../lib/frontend-telemetry/insights.mjs';

const fixture = (name) => new URL(`./fixtures/frontend-telemetry/${name}`, import.meta.url);
const zip = readFileSync(fixture('metrics.zip'));
const frontendMetrics = {
  wallMs: 2000, tokens: 37, retries: 0, chars: 42, waitMs: 100, retryMs: 0, errors: 1, peak: 62, retryTokens: 0, fixed: 12,
};

test('partial runs retain frontend-observed counts and durations without inventing token totals', () => {
  const start = '2026-01-01T00:00:00.000Z';
  const metrics = profile({
    start, wallMs: 1000, activity: [], usage: [{ input: 8, output: 3 }],
    rows: [
      { kind: 'agent', at: start, ms: null },
      { kind: 'agent', at: start, ms: 100, attempt: 2, input: { total: 4 } },
      { kind: 'person', at: start, ms: null, status: 'waiting' },
    ],
    metering: [{ input: 5, output: 3, attempt: 2 }, { input: 3, output: null, attempt: null }],
  }).metrics;
  assert.deepEqual(parseMetricsZip(metricsZip(metrics)).metrics, {
    wallMs: 1000, retries: 1, chars: 4, waitMs: 0, retryMs: 100, errors: 0, retryTokens: 8,
  });
  const run = { cohort: 'sample', closed: true, metrics };
  assert.equal(compare({ ...run, status: 'PASS' }, { ...run, status: null }).lostPass, true);
});

test('frontend metrics ZIP decodes and re-encodes byte for byte, in canonical key order', () => {
  assert.deepEqual(readBaseline(fixture('metrics.zip')), { version: 1, metrics: frontendMetrics });
  const reordered = Object.fromEntries(Object.entries(frontendMetrics).reverse());
  assert.deepEqual(metricsZip({ ...reordered, cost: 55, nanoAiu: 70 }), zip);
  const partial = metricsZip({ retries: 0, tokens: null, errors: -1, waitMs: Infinity, fixed: Number.MAX_SAFE_INTEGER + 1 });
  assert.deepEqual(parseMetricsZip(partial).metrics, { retries: 0 });
  assert.throws(() => metricsZip({ wallMs: null }), /Empty summary/);
  assert.throws(() => parseMetricsZip(Buffer.alloc(4097)), /Invalid size/);
  const corrupt = Buffer.from(zip);
  corrupt[14] ^= 1;
  assert.throws(() => parseMetricsZip(corrupt), /Invalid summary/);
});

const taskJson = readFileSync(fixture('resume-task-log.json'), 'utf8');
const frontendLog = JSON.parse(taskJson);
const start = frontendLog.header.start;
const end = frontendLog.header.end;
const report = {
  runId: frontendLog.run, startedAt: start, endedAt: end, outcome: 'PASS', events: [],
  usage: {
    reportedCallCount: 1, source: 'copilot-otel', tool: 'copilot',
    totals: { inputTokens: 30, outputTokens: 7, cacheReadTokens: 3, cacheWriteTokens: 0, reasoningTokens: 0 },
    byAgent: [{ name: 'lead', calls: 1, inputTokens: 30, outputTokens: 7, cacheReadTokens: 3, cacheWriteTokens: 0,
      reasoningTokens: 0, models: ['fixture-model'], how: ['outside every dispatch'], attribution: 'inferred' }],
    metering: frontendLog.tokens.metering,
  },
};

test('frontend task-log JSON and Markdown re-encode byte for byte for the shared fixture', () => {
  assert.equal(serializeTaskLog(frontendLog), taskJson);
  assert.equal(renderTaskLog(frontendLog, '.harness/run/fixture-run/resume-task-log.json'),
    readFileSync(fixture('resume-task-log.md'), 'utf8'));
  const backend = buildTaskLog(report, frontendLog.generatedAt);
  assert.deepEqual(Object.keys(backend), Object.keys(frontendLog));
  for (const key of ['flow', 'timeline', 'agents', 'fixCycles', 'rounds', 'operations', 'look']) {
    assert.deepEqual(backend[key], frontendLog[key], key);
  }
  assert.deepEqual(Object.keys(backend.header), Object.keys(frontendLog.header));
  assert.deepEqual(Object.keys(backend.time), Object.keys(frontendLog.time));
  assert.deepEqual(Object.keys(backend.tokens), Object.keys(frontendLog.tokens));
  assert.deepEqual(backend.tokens.total, frontendLog.tokens.total);
  assert.deepEqual(backend.tokens.perAgent, frontendLog.tokens.perAgent);
  assert.equal(backend.header.calls, null, 'backend does not track frontend loop calls');
  assert.equal(backend.time.personMs, null, 'no decision wait was recorded');
  const comparison = compareReports(null, report, parseMetricsZip(zip));
  assert.deepEqual(comparison.rows.map((row) => row.key), ['wallMs', 'tokens', 'retries', 'waitMs', 'retryMs', 'errors']);
  assert.equal(comparison.rows.find((row) => row.key === 'tokens').delta, 0);
});

test('CSV uses paired activity rows, newest first, and frontend quoting and null rules', () => {
  const open = { ...report, endedAt: null, events: [
    { kind: 'agent-start', agent: 'lead', activity: 'agent', at: start },
    { kind: 'observed-start', actor: 'driver', activity: 'build "sample"', observationId: 'a', at: end },
    { kind: 'observed-end', actor: 'driver', activity: 'build "sample"', observationId: 'a', at: end, durationMs: 0, status: 'error' },
    { kind: 'gate', gate: '=formula', status: 'go', at: end },
  ] };
  assert.equal(eventCsv(open), [
    'time,kind,name,ms,status',
    `"${end}","check","'=formula","","ok"`,
    `"${end}","driver","build ""sample""","0","error"`,
    `"${start}","agent","lead","","waiting"`,
  ].join('\r\n'));
});
