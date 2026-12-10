import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { modelCalls, parseCopilotOtel } from './usage/copilot-otel.mjs';
import { modelUsageRecords, parseNormalizedUsage } from './usage/normalized-records.mjs';
import { ensurePrivateDirectories } from './private-store.mjs';

const SCHEMA_VERSION = 1;
const DEFAULT_DIR = 'private/harness-telemetry';
const METRICS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'totalNanoAiu', 'reportedDurationMs'];
const LABEL = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const US_ID = /^US-[A-Za-z0-9-]{1,60}$/;

const fail = (message) => { throw new Error(message); };
const iso = (value) => {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) fail(`invalid timestamp: ${value}`);
  return new Date(time).toISOString();
};

function readJson(file, label) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) {
    fail(`cannot read ${label} JSON: ${error.message}`);
  }
}

function safeNote(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 240 || /[\u0000-\u001f\u007f]/.test(value)) {
    fail('note must be plain text of at most 240 characters');
  }
  const note = value.trim();
  if (
    !note || /(?:https?:\/\/|www\.)/i.test(note) || /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(note) ||
    /\b(?:password|passwd|secret|token|api[_-]?key|client[_-]?secret)\s*[:=]/i.test(note) ||
    /\b\d{8,}\b/.test(note)
  ) fail('note contains content that must be omitted or redacted before logging');
  return note;
}

function label(value, name, optional = false) {
  if (value == null || value === '') {
    if (optional) return null;
    fail(`${name} is required`);
  }
  if (typeof value !== 'string' || !LABEL.test(value)) fail(`${name} must be a short identifier`);
  return value;
}

function recordIdentity(record) {
  if (!record || typeof record !== 'object' || !US_ID.test(record.us ?? '')) fail('run-record must contain a valid us identifier');
  if (!['backend', 'frontend', 'contracts'].includes(record.repo)) fail('run-record repo must be backend, frontend or contracts');
  return { us: record.us, repo: record.repo, contractVersion: record.contractVersion ?? null };
}

function pathInside(root, file, labelName) {
  const absolute = resolve(root, file);
  const rel = relative(root, absolute);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) fail(`${labelName} must be inside --root`);
  return absolute;
}

function assertNoSymlink(root, path) {
  let current = resolve(root);
  if (existsSync(current) && lstatSync(current).isSymbolicLink()) fail(`refusing to write through symlink: ${current}`);
  const rel = relative(current, resolve(path));
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) fail('write path must be inside --root');
  for (const part of rel.split(sep)) {
    if (!part || part === '.') continue;
    current = join(current, part);
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) fail(`refusing to write through symlink: ${current}`);
  }
}

function ignoredByGit(root, relPath) {
  try {
    execFileSync('git', ['-C', root, 'check-ignore', '-q', '--no-index', '--', relPath], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function atomicJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  renameSync(temp, file);
}

function recordFile(root, path) {
  const file = pathInside(root, path, '--record');
  assertNoSymlink(root, file);
  if (!existsSync(file)) fail(`run-record does not exist: ${path}`);
  const record = readJson(file, '--record');
  return { file, record, identity: recordIdentity(record), root };
}

function telemetryLocation(root, record, runId) {
  if (!RUN_ID.test(runId ?? '')) fail('--run must be a short identifier');
  const relPath = `${DEFAULT_DIR}/${record.us}/${runId}.json`;
  if (!ignoredByGit(root, relPath)) fail(`refusing to write telemetry: ${relPath} is not ignored by git`);
  const file = pathInside(root, relPath, 'telemetry path');
  assertNoSymlink(root, file);
  return { file, relPath };
}

function save(recordInfo, telemetry, file, relPath) {
  telemetry.updatedAt = new Date().toISOString();
  ensurePrivateDirectories(recordInfo.root, relPath);
  atomicJson(file, telemetry);
  const record = recordInfo.record;
  const refs = record.executionTelemetry?.runs ?? [];
  const next = refs.filter((item) => item.runId !== telemetry.runId);
  next.push({
    runId: telemetry.runId,
    file: relPath,
    status: telemetry.endedAt ? 'complete' : 'running',
    usageStatus: telemetry.usage.status,
    startedAt: telemetry.startedAt,
    endedAt: telemetry.endedAt,
  });
  record.executionTelemetry = { ...(record.executionTelemetry ?? {}), runs: next };
  atomicJson(recordInfo.file, record);
}

function freshTelemetry(identity, runId, at) {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId,
    userStory: identity,
    startedAt: at,
    endedAt: null,
    events: [{ id: 'event-1', at, kind: 'run-start', actor: 'system', stage: null, gate: null, agent: null, activity: null, outcome: null, status: null, cycle: null, durationMs: null, note: null }],
    usage: { status: 'unavailable', source: null, importedAt: null, calls: [], imports: [], tariff: null, costEstimate: null },
  };
}

function latestEvent(telemetry, kind, activity) {
  return telemetry.events.findLast((event) => event.kind === kind && event.activity === activity);
}

function matchInterval(telemetry, kind, at, field) {
  const starts = telemetry.events.filter((event) => event.kind === `${kind}-start` && Date.parse(event.at) <= at);
  const active = starts.filter((start) => !telemetry.events.some((event) => (
    event.kind === `${kind}-end` && event.activity === start.activity && Date.parse(event.at) <= at
  )));
  const labels = [...new Set(active.map((event) => event[field]).filter(Boolean))];
  return labels.length === 1 ? { value: labels[0], ambiguous: false } : { value: null, ambiguous: labels.length > 1 };
}

function usageCall(span, telemetry, identity) {
  const at = span.at;
  const stage = matchInterval(telemetry, 'stage', at, 'stage');
  const agent = matchInterval(telemetry, 'agent', at, 'agent');
  const gate = matchInterval(telemetry, 'gate', at, 'gate');
  const intervalFlags = [stage, agent, gate].filter((item) => item.ambiguous).length;
  const model = typeof span.model === 'string' && LABEL.test(span.model) ? span.model : null;
  return {
    at: new Date(at).toISOString(),
    userStory: identity.us,
    stage: stage.value,
    gate: gate.value,
    agent: agent.value ?? (typeof span.agent === 'string' && LABEL.test(span.agent) ? span.agent : null),
    model,
    ...Object.fromEntries(METRICS.map((key) => [key, span[key] ?? null])),
    attribution: intervalFlags ? 'ambiguous' : stage.value || agent.value || gate.value ? 'attributed' : 'run-only',
  };
}

function sumMetric(calls, key) {
  if (!calls.length || calls.some((call) => call[key] == null)) return null;
  return calls.reduce((sum, call) => sum + call[key], 0);
}

function totalMetrics(calls) {
  return Object.fromEntries(METRICS.map((key) => [key, sumMetric(calls, key)]));
}

function tariffData(file) {
  const tariff = readJson(file, '--tariff');
  if (!/^[A-Z]{3}$/.test(tariff.currency ?? '')) fail('tariff currency must be a 3-letter uppercase code');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tariff.effectiveDate ?? '') || !Number.isFinite(Date.parse(`${tariff.effectiveDate}T00:00:00Z`))) {
    fail('tariff effectiveDate must be YYYY-MM-DD');
  }
  if (typeof tariff.basis !== 'string' || !tariff.basis.trim() || tariff.basis.length > 180) fail('tariff basis must explain what the quoted rates cover');
  for (const key of ['inputPerMillion', 'outputPerMillion']) {
    if (typeof tariff[key] !== 'number' || !Number.isFinite(tariff[key]) || tariff[key] < 0) fail(`tariff ${key} must be an explicit non-negative number`);
  }
  return {
    currency: tariff.currency,
    effectiveDate: tariff.effectiveDate,
    basis: safeNote(tariff.basis),
    inputPerMillion: tariff.inputPerMillion,
    outputPerMillion: tariff.outputPerMillion,
  };
}

function estimateCost(calls, tariff) {
  if (!tariff) return { status: 'unavailable', amount: null, currency: null, effectiveDate: null };
  const input = sumMetric(calls, 'inputTokens');
  const output = sumMetric(calls, 'outputTokens');
  if (input == null || output == null || !calls.length) {
    return { status: 'unavailable', amount: null, currency: tariff.currency, effectiveDate: tariff.effectiveDate };
  }
  const amount = input * tariff.inputPerMillion / 1_000_000 + output * tariff.outputPerMillion / 1_000_000;
  return { status: 'estimated', amount: Number(amount.toFixed(8)), currency: tariff.currency, effectiveDate: tariff.effectiveDate };
}

export function startRun({ root = process.cwd(), recordPath, runId, at = new Date().toISOString() }) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const atIso = iso(at);
  const { file, relPath } = telemetryLocation(base, recordInfo.identity, runId);
  if (existsSync(file)) fail(`run already exists: ${runId}`);
  assertNoSymlink(base, file);
  const telemetry = freshTelemetry(recordInfo.identity, runId, atIso);
  save(recordInfo, telemetry, file, relPath);
  return { file: relPath, runId, startedAt: atIso };
}

export function recordEvent({ root = process.cwd(), recordPath, runId, kind, at = new Date().toISOString(), ...input }) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const { file, relPath } = telemetryLocation(base, recordInfo.identity, runId);
  if (!existsSync(file)) fail(`no telemetry run ${runId}; start it first`);
  ensurePrivateDirectories(base, relPath);
  const telemetry = readJson(file, 'telemetry');
  if (telemetry.schemaVersion !== SCHEMA_VERSION || telemetry.runId !== runId) fail('telemetry schema or run id mismatch');
  if (JSON.stringify(telemetry.userStory) !== JSON.stringify(recordInfo.identity)) fail('run-record identity does not match telemetry');
  if (telemetry.endedAt) fail(`run ${runId} is already closed`);
  if (telemetry.events.length >= 10000) fail('run event limit reached');
  const atIso = iso(at);
  const time = Date.parse(atIso);
  const start = Date.parse(telemetry.startedAt);
  if (time < start) fail('event timestamp is before run start');
  if (kind === 'run-end') {
    if (time < Date.parse(telemetry.events.at(-1).at)) fail('run-end timestamp is before the latest event');
    const open = telemetry.events.filter((event) => /^(stage|agent|gate)-start$/.test(event.kind)).filter((event) => (
      !telemetry.events.some((candidate) => candidate.kind === event.kind.replace('-start', '-end') && candidate.activity === event.activity)
    ));
    if (open.length) fail(`cannot end run with open activities: ${open.map((event) => event.activity).join(', ')}`);
    telemetry.events.push({ id: `event-${telemetry.events.length + 1}`, at: atIso, kind, actor: 'system', stage: null, gate: null, agent: null, activity: null, outcome: null, status: null, cycle: null, durationMs: time - start, note: null });
    telemetry.endedAt = atIso;
    save(recordInfo, telemetry, file, relPath);
    return { runId, endedAt: atIso, durationMs: time - start };
  }

  const validKinds = ['stage-start', 'stage-end', 'agent-start', 'agent-end', 'gate-start', 'gate-end', 'decision', 'gate', 'correction', 'human-intervention'];
  if (!validKinds.includes(kind)) fail(`unsupported event kind: ${kind}`);
  const stage = label(input.stage, '--stage', !['stage-start', 'stage-end', 'agent-start', 'agent-end', 'gate-start', 'gate-end', 'decision', 'gate', 'correction', 'human-intervention'].includes(kind));
  const gate = label(input.gate, '--gate', !kind.startsWith('gate'));
  const agent = label(input.agent, '--agent', !kind.startsWith('agent'));
  const activity = label(input.activity, '--activity', !kind.endsWith('-start') && !kind.endsWith('-end'));
  const status = label(input.status, '--status', !['gate', 'gate-end'].includes(kind));
  const outcome = label(input.outcome, '--outcome', !['stage-end', 'agent-end', 'gate-end', 'correction', 'human-intervention'].includes(kind));
  const actor = label(input.actor ?? (kind === 'human-intervention' ? 'human' : kind === 'gate' || kind.startsWith('gate-') ? 'gate' : 'agent'), '--actor');
  if (kind.startsWith('agent-') && !agent) fail(`--agent is required for ${kind}`);
  if (kind.startsWith('gate-') && !gate) fail(`--gate is required for ${kind}`);
  if (kind === 'human-intervention' && actor !== 'human') fail('human-intervention actor must be human');
  const cycle = input.cycle == null ? null : Number(input.cycle);
  if (kind === 'correction' && (!Number.isInteger(cycle) || cycle < 1)) fail('--cycle must be a positive integer for correction events');
  const note = safeNote(input.note);
  let durationMs = null;

  if (kind.endsWith('-start')) {
    if (telemetry.events.some((event) => event.kind === kind && event.activity === activity)) fail(`activity already started: ${activity}`);
  }
  if (kind.endsWith('-end')) {
    const category = kind.slice(0, -4);
    const startEvent = latestEvent(telemetry, `${category}-start`, activity);
    if (!startEvent || telemetry.events.some((event) => event.kind === kind && event.activity === activity)) fail(`no open ${category} activity: ${activity}`);
    if (Date.parse(startEvent.at) > time) fail('activity end is before its start');
    durationMs = time - Date.parse(startEvent.at);
  }
  telemetry.events.push({
    id: `event-${telemetry.events.length + 1}`, at: atIso, kind, actor, stage, gate, agent, activity,
    outcome, status, cycle, durationMs, note,
  });
  save(recordInfo, telemetry, file, relPath);
  return { runId, eventId: `event-${telemetry.events.length}`, kind, at: atIso, durationMs };
}

export function importCopilotOtel({ root = process.cwd(), recordPath, runId, file: usagePath, tariff: tariffPath = null, at = new Date().toISOString() }) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const { file, relPath } = telemetryLocation(base, recordInfo.identity, runId);
  if (!existsSync(file)) fail(`no telemetry run ${runId}; start it first`);
  if (!existsSync(usagePath)) fail(`usage export does not exist: ${usagePath}`);
  const telemetry = readJson(file, 'telemetry');
  if (JSON.stringify(telemetry.userStory) !== JSON.stringify(recordInfo.identity)) fail('run-record identity does not match telemetry');
  if (telemetry.endedAt == null) fail('usage import requires a closed run (run-start and run-end events)');
  if (telemetry.usage.imports.length) fail('usage was already imported for this run; start a new run to avoid duplicate attribution');
  const runStart = Date.parse(telemetry.startedAt);
  const runEnd = Date.parse(telemetry.endedAt);
  const spans = parseCopilotOtel(readFileSync(usagePath, 'utf8'));
  const calls = modelCalls(spans).filter((span) => span.at >= runStart && span.at <= runEnd).map((span) => usageCall(span, telemetry, recordInfo.identity));
  if (calls.length > 5000) fail('usage import exceeds the 5000-call limit');
  const tariff = tariffPath ? tariffData(tariffPath) : null;
  const digest = createHash('sha256').update(readFileSync(usagePath)).digest('hex');
  telemetry.usage = {
    status: calls.length ? 'reported' : 'unavailable',
    source: calls.length ? 'copilot-otel' : null,
    importedAt: iso(at),
    imports: [{ source: 'copilot-otel', importedCallCount: calls.length, sourceDigest: digest }],
    calls,
    tariff,
    costEstimate: estimateCost(calls, tariff),
  };
  save(recordInfo, telemetry, file, relPath);
  return {
    runId, importedCallCount: calls.length,
    reportedCallCount: calls.length ? calls.length : null,
    usageStatus: telemetry.usage.status, costStatus: telemetry.usage.costEstimate.status,
  };
}

export function importNormalizedUsage({ root = process.cwd(), recordPath, runId, file: usagePath, tariff: tariffPath = null, at = new Date().toISOString() }) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const { file, relPath } = telemetryLocation(base, recordInfo.identity, runId);
  if (!existsSync(file)) fail(`no telemetry run ${runId}; start it first`);
  if (!existsSync(usagePath)) fail(`normalized usage export does not exist: ${usagePath}`);
  const telemetry = readJson(file, 'telemetry');
  if (JSON.stringify(telemetry.userStory) !== JSON.stringify(recordInfo.identity)) fail('run-record identity does not match telemetry');
  if (telemetry.endedAt == null) fail('usage import requires a closed run (run-start and run-end events)');
  if (telemetry.usage.imports.length) fail('usage was already imported for this run; start a new run to avoid duplicate attribution');
  const raw = readFileSync(usagePath);
  const records = parseNormalizedUsage(raw.toString('utf8'));
  const runStart = Date.parse(telemetry.startedAt);
  const runEnd = Date.parse(telemetry.endedAt);
  const calls = modelUsageRecords(records).filter((row) => row.at >= runStart && row.at <= runEnd)
    .map((row) => usageCall(row, telemetry, recordInfo.identity));
  if (calls.length > 5000) fail('usage import exceeds the 5000-call limit');
  const tariff = tariffPath ? tariffData(tariffPath) : null;
  const digest = createHash('sha256').update(raw).digest('hex');
  telemetry.usage = {
    status: calls.length ? 'reported' : 'unavailable',
    source: calls.length ? 'normalized-assistant-usage' : null,
    importedAt: iso(at),
    imports: [{ source: 'normalized-assistant-usage', importedCallCount: calls.length, sourceDigest: digest }],
    calls,
    tariff,
    costEstimate: estimateCost(calls, tariff),
  };
  save(recordInfo, telemetry, file, relPath);
  return {
    runId, importedCallCount: calls.length,
    reportedCallCount: calls.length ? calls.length : null,
    usageStatus: telemetry.usage.status, costStatus: telemetry.usage.costEstimate.status,
  };
}

function groupCalls(calls, field) {
  const groups = new Map();
  for (const call of calls) {
    const key = call[field] ?? 'unassigned';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(call);
  }
  return [...groups].map(([name, group]) => ({ name, calls: group.length, ...totalMetrics(group) }));
}

function durations(telemetry, kind, field) {
  return telemetry.events.filter((event) => event.kind === `${kind}-end` && event.durationMs != null).map((event) => ({
    name: event[field] ?? 'unassigned', durationMs: event.durationMs,
  }));
}

export function buildReport({ root = process.cwd(), recordPath, runId }) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const { file, relPath } = telemetryLocation(base, recordInfo.identity, runId);
  if (!existsSync(file)) fail(`no telemetry run ${runId}; start it first`);
  ensurePrivateDirectories(base, relPath);
  const telemetry = readJson(file, 'telemetry');
  if (JSON.stringify(telemetry.userStory) !== JSON.stringify(recordInfo.identity)) fail('run-record identity does not match telemetry');
  const eventCounts = Object.fromEntries(['decision', 'correction', 'human-intervention'].map((kind) => [kind, telemetry.events.filter((event) => event.kind === kind).length]));
  const gates = telemetry.events.filter((event) => event.kind === 'gate' || event.kind === 'gate-end').map((event) => ({
    gate: event.gate, status: event.status, outcome: event.outcome, durationMs: event.durationMs, at: event.at,
  }));
  const stages = groupCalls(telemetry.usage.calls, 'stage').map((row) => ({
    ...row,
    durationMs: durations(telemetry, 'stage', 'stage')
      .filter((item) => item.name === row.name).reduce((sum, item) => sum + item.durationMs, 0) || null,
  }));
  const totals = totalMetrics(telemetry.usage.calls);
  const usage = {
    status: telemetry.usage.status,
    source: telemetry.usage.source,
    importedCallCount: telemetry.usage.calls.length,
    reportedCallCount: telemetry.usage.status === 'reported' ? telemetry.usage.calls.length : null,
    models: [...new Set(telemetry.usage.calls.map((call) => call.model).filter(Boolean))],
    totals,
    byStage: stages,
    byGate: groupCalls(telemetry.usage.calls, 'gate'),
    costEstimate: telemetry.usage.costEstimate ?? { status: 'unavailable', amount: null, currency: null, effectiveDate: null },
  };
  return {
    runId,
    file: relPath,
    userStory: telemetry.userStory.us,
    repo: telemetry.userStory.repo,
    startedAt: telemetry.startedAt,
    endedAt: telemetry.endedAt,
    durationMs: telemetry.endedAt ? Date.parse(telemetry.endedAt) - Date.parse(telemetry.startedAt) : null,
    counts: { ...eventCounts, gates: gates.length, failedGates: gates.filter((gate) => ['fail', 'no-go', 'blocked'].includes(gate.status)).length },
    gates,
    stages: [...new Set(telemetry.events.filter((event) => event.kind === 'stage-end').map((event) => event.stage))].map((stage) => ({
      stage,
      durationMs: durations(telemetry, 'stage', 'stage').filter((event) => event.name === stage).reduce((sum, event) => sum + event.durationMs, 0),
    })),
    agents: [...new Set(telemetry.events.filter((event) => event.kind === 'agent-end').map((event) => event.agent))].map((agent) => ({
      agent,
      durationMs: durations(telemetry, 'agent', 'agent').filter((event) => event.name === agent).reduce((sum, event) => sum + event.durationMs, 0),
    })),
    decisions: telemetry.events.filter((event) => event.kind === 'decision'),
    corrections: telemetry.events.filter((event) => event.kind === 'correction'),
    humanInterventions: telemetry.events.filter((event) => event.kind === 'human-intervention'),
    usage,
  };
}

export function renderReport(report) {
  const value = (metric) => metric == null ? 'unavailable' : String(metric);
  const rows = [
    `# Execution telemetry: ${report.userStory}`,
    '',
    `- Run: ${report.runId}`,
    `- Repository: ${report.repo}`,
    `- Duration (ms): ${value(report.durationMs)}`,
    `- Decisions: ${report.counts.decision}; corrections: ${report.counts.correction}; human interventions: ${report.counts['human-intervention']}`,
    `- Usage source: ${report.usage.status === 'reported' ? report.usage.source : 'unavailable'}`,
    `- Imported call records: ${report.usage.importedCallCount}`,
    `- Platform-reported model calls: ${value(report.usage.reportedCallCount)}`,
    `- Input/output tokens: ${value(report.usage.totals.inputTokens)} / ${value(report.usage.totals.outputTokens)}`,
    `- Cache read/write tokens: ${value(report.usage.totals.cacheReadTokens)} / ${value(report.usage.totals.cacheWriteTokens)}`,
    `- Reported AIU (nano units, not currency): ${value(report.usage.totals.totalNanoAiu)}`,
    `- Cost: ${report.usage.costEstimate.status === 'estimated' ? `${report.usage.costEstimate.amount} ${report.usage.costEstimate.currency} (tariff ${report.usage.costEstimate.effectiveDate})` : 'unavailable'}`,
    '',
    '## Stage usage and durations',
    '',
    '| Stage | Duration (ms) | Imported call records | Input tokens | Output tokens |',
    '|---|---:|---:|---:|---:|',
    ...(report.stages.length ? report.stages.map((row) => {
      const usage = report.usage.byStage.find((item) => item.name === row.stage);
      return `| ${row.stage} | ${row.durationMs} | ${usage ? usage.calls : 'unavailable'} | ${value(usage?.inputTokens ?? null)} | ${value(usage?.outputTokens ?? null)} |`;
    }) : ['| unavailable | unavailable | unavailable | unavailable | unavailable |']),
    '',
    '## Gates',
    '',
    '| Gate | Status | Outcome | Duration (ms) | Imported call records | Input tokens | Output tokens |',
    '|---|---|---|---:|---:|---:|---:|',
    ...(report.gates.length ? report.gates.map((gate) => {
      const usage = report.usage.byGate.find((row) => row.name === gate.gate);
      return `| ${gate.gate ?? 'unavailable'} | ${gate.status ?? 'unavailable'} | ${gate.outcome ?? 'unavailable'} | ${value(gate.durationMs)} | ${usage ? usage.calls : 'unavailable'} | ${value(usage?.inputTokens ?? null)} | ${value(usage?.outputTokens ?? null)} |`;
    }) : ['| unavailable | unavailable | unavailable | unavailable | unavailable | unavailable | unavailable |']),
    '',
    '## Decisions, corrections and human interventions',
    '',
    ...[
      ...report.decisions.map((event) => `- Decision (${event.stage ?? 'stage unavailable'}): ${event.note ?? 'summary unavailable'}`),
      ...report.corrections.map((event) => `- Correction cycle ${event.cycle ?? 'unavailable'} (${event.stage ?? 'stage unavailable'}): ${event.note ?? event.outcome ?? 'reason unavailable'}`),
      ...report.humanInterventions.map((event) => `- Human intervention (${event.stage ?? 'stage unavailable'}): ${event.note ?? 'summary unavailable'}`),
    ],
    ...(report.decisions.length + report.corrections.length + report.humanInterventions.length ? [] : ['- None recorded.']),
    '',
    `Usage file: \`${report.file}\``,
    '',
  ];
  return rows.join('\n');
}

