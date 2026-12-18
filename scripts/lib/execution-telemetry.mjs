import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { modelCalls, parseCopilotOtel } from './usage/copilot-otel.mjs';
import { modelUsageRecords, parseNormalizedUsage } from './usage/normalized-records.mjs';
import { readDevinUsage } from './usage/devin-local.mjs';
import { activityPath, readActivity } from './execution-activity.mjs';
import { ensurePrivateDirectories, privateFile, readPrivateJson, writePrivateJson } from './private-store.mjs';
import { WORK_ID, workId, runIdentity } from './openspec.mjs';

const SCHEMA_VERSION = 1;
export const TELEMETRY_DIR = 'private/harness-telemetry';
const METRICS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'totalNanoAiu', 'reportedDurationMs'];
const LABEL = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const RUN_OUTCOMES = ['PASS', 'PARTIAL', 'FAIL', 'BLOCKED'];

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
  const change = workId(record);
  if (typeof change !== 'string' || !WORK_ID.test(change)) fail('run-record must contain a valid OpenSpec change identifier');
  if (!['backend', 'frontend', 'contracts'].includes(record.repo)) fail('run-record repo must be backend, frontend or contracts');
  return { change, repo: record.repo, contractVersion: record.contractVersion ?? null };
}

function recordFile(root, path) {
  const { file, relativePath } = privateFile(root, path);
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) fail(`run-record must be an existing regular file: ${path}`);
  const record = readJson(file, '--record');
  return { file, relativePath, record, identity: recordIdentity(record), root };
}

function telemetryLocation(root, record, runId) {
  if (!RUN_ID.test(runId ?? '')) fail('--run must be a short identifier');
  const relPath = `${TELEMETRY_DIR}/${workId(record)}/${runId}.json`;
  const { file } = privateFile(root, relPath);
  return { file, relPath };
}

function save(recordInfo, telemetry, file, relPath) {
  telemetry.updatedAt = new Date().toISOString();
  ensurePrivateDirectories(recordInfo.root, relPath);
  ensurePrivateDirectories(recordInfo.root, recordInfo.relativePath);
  writePrivateJson(file, telemetry);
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
  writePrivateJson(recordInfo.file, record);
}

function freshTelemetry(identity, runId, at, benchmark) {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId,
    change: identity,
    benchmark,
    outcome: null,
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
  return active.length === 1 ? { value: active[0][field], ambiguous: false } : { value: null, ambiguous: active.length > 1 };
}

function usageCall(span, telemetry, identity) {
  const at = span.at;
  const stage = matchInterval(telemetry, 'stage', at, 'stage');
  const agent = matchInterval(telemetry, 'agent', at, 'agent');
  const gate = matchInterval(telemetry, 'gate', at, 'gate');
  const intervalFlags = [stage, agent, gate].filter((item) => item.ambiguous).length;
  const model = typeof span.model === 'string' && LABEL.test(span.model) ? span.model : null;
  const agentName = agent.value ?? (!agent.ambiguous && typeof span.agent === 'string' && LABEL.test(span.agent) ? span.agent : null);
  return {
    at: new Date(at).toISOString(),
    change: identity.change,
    stage: stage.value,
    gate: gate.value,
    agent: agentName,
    agentSource: agent.value ? 'recorded agent interval' : agentName ? 'agent name on the span' : null,
    model,
    ...Object.fromEntries(METRICS.map((key) => [key, span[key] ?? null])),
    attribution: intervalFlags ? 'ambiguous' : stage.value || agentName || gate.value ? 'attributed' : 'run-only',
  };
}

function sumMetric(calls, key) {
  if (!calls.length || calls.some((call) => call[key] == null)) return null;
  const sum = calls.reduce((sum, call) => sum + call[key], 0);
  return Number.isFinite(sum) ? sum : null;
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
  return {
    status: Number.isFinite(amount) ? 'estimated' : 'unavailable',
    amount: Number.isFinite(amount) ? Number(amount.toFixed(8)) : null,
    currency: tariff.currency,
    effectiveDate: tariff.effectiveDate,
  };
}

export function startRun({ root = process.cwd(), recordPath, runId, at = new Date().toISOString(), benchmark }) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const atIso = iso(at);
  const { file, relPath } = telemetryLocation(base, recordInfo.identity, runId);
  if (existsSync(file)) fail(`run already exists: ${runId}`);
  const telemetry = freshTelemetry(recordInfo.identity, runId, atIso, label(benchmark, '--benchmark', true));
  save(recordInfo, telemetry, file, relPath);
  return { file: relPath, activityFile: activityPath(relPath), runId, startedAt: atIso };
}

export function recordEvent({ root = process.cwd(), recordPath, runId, kind, at = new Date().toISOString(), ...input }) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const { file, relPath, telemetry } = loadRun(base, recordInfo.identity, runId);
  if (telemetry.endedAt) fail(`run ${runId} is already closed`);
  if (telemetry.events.length >= 10000) fail('run event limit reached');
  const atIso = iso(at);
  const time = Date.parse(atIso);
  const start = Date.parse(telemetry.startedAt);
  if (time < start) fail('event timestamp is before run start');
  if (kind === 'run-end') {
    if (telemetry.events.some((event) => time < Date.parse(event.at))) fail('run-end timestamp is before the latest event');
    const outcome = label(input.outcome, '--outcome', true)?.toUpperCase() ?? null;
    if (outcome != null && !RUN_OUTCOMES.includes(outcome)) fail('run outcome must be PASS, PARTIAL, FAIL or BLOCKED');
    const open = telemetry.events.filter((event) => /^(stage|agent|gate)-start$/.test(event.kind)).filter((event) => (
      !telemetry.events.some((candidate) => candidate.kind === event.kind.replace('-start', '-end') && candidate.activity === event.activity)
    ));
    if (open.length) fail(`cannot end run with open activities: ${open.map((event) => event.activity).join(', ')}`);
    telemetry.events.push({ id: `event-${telemetry.events.length + 1}`, at: atIso, kind, actor: 'system', stage: null, gate: null, agent: null, activity: null, outcome, status: null, cycle: null, durationMs: time - start, note: null });
    telemetry.endedAt = atIso;
    telemetry.outcome = outcome;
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
    if (startEvent.stage !== stage || startEvent[category] !== { stage, agent, gate }[category]) fail(`end labels do not match start for ${activity}`);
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

function importUsage({ root = process.cwd(), recordPath, runId, tariff: tariffPath = null, at = new Date().toISOString() }, source, load) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const { file, relPath, telemetry } = loadRun(base, recordInfo.identity, runId);
  if (telemetry.endedAt == null) fail('usage import requires a closed run (run-start and run-end events)');
  if (telemetry.usage.imports.length) fail('usage was already imported for this run; start a new run to avoid duplicate attribution');
  const runStart = Date.parse(telemetry.startedAt);
  const runEnd = Date.parse(telemetry.endedAt);
  const { records, digest = null } = load(runStart, runEnd);
  const calls = records.filter((row) => row.at >= runStart && row.at <= runEnd)
    .map((row) => usageCall(row, telemetry, recordInfo.identity));
  if (calls.length > 5000) fail('usage import exceeds the 5000-call limit');
  const tariff = tariffPath ? tariffData(tariffPath) : null;
  telemetry.usage = {
    status: calls.length ? 'reported' : 'unavailable',
    source: calls.length ? source : null,
    importedAt: iso(at),
    imports: [{ source, importedCallCount: calls.length, sourceDigest: digest }],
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

function loadExport(file, parse) {
  const raw = readFileSync(file);
  return { records: parse(raw.toString('utf8')), digest: createHash('sha256').update(raw).digest('hex') };
}

export function importCopilotOtel(options) {
  return importUsage(options, 'copilot-otel', () => loadExport(options.file, (text) => modelCalls(parseCopilotOtel(text))));
}

export function importNormalizedUsage(options) {
  return importUsage(options, 'normalized-assistant-usage',
    () => loadExport(options.file, (text) => modelUsageRecords(parseNormalizedUsage(text))));
}

export function importDevinLocal(options) {
  return importUsage(options, 'devin-local', (from, to) => ({
    records: readDevinUsage(options.file, options.session, from, to),
  }));
}

function groupCalls(calls, field, names = [], tariff = null) {
  const groups = new Map(names.map((name) => [name, []]));
  for (const call of calls) {
    const key = call[field] ?? null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(call);
  }
  return [...groups].map(([name, group]) => ({
    name: name ?? 'unassigned', ...(name == null ? { unassigned: true } : {}),
    calls: group.length || null, ...totalMetrics(group),
    ...(field === 'agent' ? {
      costEstimate: estimateCost(group, tariff),
      models: [...new Set(group.map((call) => call.model).filter(Boolean))],
      how: name == null ? ['unassigned'] : [...new Set(group.map((call) => call.agentSource ?? 'recorded attribution'))],
      attribution: group.length && group.every((call) => call.agentSource === 'agent name on the span') ? 'named' : 'inferred',
    } : {}),
  }));
}

function durations(telemetry, kind, field) {
  return telemetry.events.filter((event) => event.kind === `${kind}-end` && event.durationMs != null).map((event) => ({
    name: event[field] ?? 'unassigned', durationMs: event.durationMs,
  }));
}

export function buildReport({ root = process.cwd(), recordPath, runId }) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const { relPath, telemetry } = loadRun(base, recordInfo.identity, runId);
  ensurePrivateDirectories(base, relPath);
  return projectReport(telemetry, relPath, readActivity(base, relPath, telemetry));
}

export function loadRun(root, record, runId, { matchContractVersion = true } = {}) {
  const identity = recordIdentity(record);
  const { file, relPath } = telemetryLocation(root, identity, runId);
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) fail(`no regular telemetry file for run ${runId}; start it first`);
  const telemetry = readTelemetry(file, runId);
  const stored = recordIdentity(runIdentity(telemetry));
  if (stored.change !== identity.change || stored.repo !== identity.repo
    || (matchContractVersion && stored.contractVersion !== identity.contractVersion)) {
    fail('run-record identity does not match telemetry');
  }
  return { file, relPath, telemetry };
}

function readTelemetry(file, runId) {
  const telemetry = readPrivateJson(file, 'telemetry');
  if (telemetry.schemaVersion !== SCHEMA_VERSION || telemetry.runId !== runId) fail('telemetry schema or run id mismatch');
  return telemetry;
}

export function listReports(root) {
  const dir = resolve(root, TELEMETRY_DIR);
  if (!lstatSync(dir, { throwIfNoEntry: false })) return [];
  privateFile(root, `${TELEMETRY_DIR}/index.html`);
  return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()
    && WORK_ID.test(entry.name)).flatMap(({ name }) => (
    readdirSync(resolve(dir, name), { withFileTypes: true }).filter((entry) => entry.isFile()
      && entry.name.endsWith('.json') && RUN_ID.test(entry.name.slice(0, -5))).map((entry) => {
      const path = `${TELEMETRY_DIR}/${name}/${entry.name}`;
      const { file } = privateFile(root, path);
      const telemetry = readTelemetry(file, entry.name.slice(0, -5));
      const identity = recordIdentity(runIdentity(telemetry));
      if (name !== identity.change) fail(`telemetry identity does not match its directory: ${path}`);
      return projectReport(telemetry, path, readActivity(root, path, telemetry));
    })
  ));
}

function projectReport(telemetry, relPath, observed) {
  const identity = runIdentity(telemetry);
  const eventCounts = Object.fromEntries(['decision', 'correction', 'human-intervention'].map((kind) => [kind, telemetry.events.filter((event) => event.kind === kind).length]));
  const gates = telemetry.events.filter((event) => event.kind === 'gate' || event.kind === 'gate-end').map((event) => ({
    gate: event.gate, status: event.status, outcome: event.outcome, durationMs: event.durationMs, at: event.at,
  }));
  const stageTimes = durations(telemetry, 'stage', 'stage');
  const stages = groupCalls(telemetry.usage.calls, 'stage', [...new Set(stageTimes.map((row) => row.name))]).map((row) => {
    const times = row.unassigned ? [] : stageTimes.filter((item) => item.name === row.name);
    return { ...row, durationMs: sumMetric(times, 'durationMs') };
  });
  const totals = totalMetrics(telemetry.usage.calls);
  const usage = {
    status: telemetry.usage.status,
    source: telemetry.usage.source,
    importedCallCount: telemetry.usage.calls.length,
    reportedCallCount: telemetry.usage.status === 'reported' ? telemetry.usage.calls.length : null,
    models: [...new Set(telemetry.usage.calls.map((call) => call.model).filter(Boolean))],
    totals,
    byStage: stages,
    byGate: groupCalls(telemetry.usage.calls, 'gate', [...new Set(gates.map((row) => row.gate))]),
    byAgent: groupCalls(telemetry.usage.calls, 'agent',
      [...new Set(telemetry.events.filter((event) => event.kind === 'agent-start').map((event) => event.agent))],
      telemetry.usage.tariff),
    metering: telemetry.usage.calls.map((call) => ({
      agent: call.agent ?? 'unassigned', at: Date.parse(call.at), attempt: null,
      how: call.agentSource ?? (call.agent ? 'recorded attribution' : 'unassigned'),
      cacheRead: call.cacheReadTokens, model: call.model, input: call.inputTokens, output: call.outputTokens,
      context: null, fixed: null, limit: null, usd: null,
    })),
    costEstimate: telemetry.usage.costEstimate ?? { status: 'unavailable', amount: null, currency: null, effectiveDate: null },
  };
  return {
    runId: telemetry.runId,
    file: relPath,
    change: identity.change,
    repo: identity.repo,
    contractVersion: identity.contractVersion,
    benchmark: telemetry.benchmark ?? null,
    outcome: telemetry.outcome ?? null,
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
    events: [...telemetry.events, ...observed].sort((a, b) => a.at.localeCompare(b.at)),
    usage,
  };
}

export function renderReport(report) {
  const value = (metric) => metric == null ? 'unavailable' : String(metric);
  const cost = (estimate) => estimate.status === 'estimated'
    ? `${estimate.amount} ${estimate.currency} (tariff ${estimate.effectiveDate})` : 'unavailable';
  const cell = (item) => value(item).replace(/[\\|`<>]/g, '\\$&');
  const breakdown = (dimension, groups, timeFor = null) => [
    `| ${dimension} |${timeFor ? ' Activity time (ms) |' : ''} Imported calls | Input | Output | Cache read | Cache write | Reasoning | Nano AIU | Call time (ms) |${dimension === 'Agent' ? ' Estimated cost |' : ''}`,
    `|---|${timeFor ? '---:|' : ''}${'---:|'.repeat(8)}${dimension === 'Agent' ? '---|' : ''}`,
    ...groups.map((row) => `| ${[row.unassigned ? '(unassigned)' : row.name,
      ...(timeFor ? [timeFor(row)] : []), row.calls, ...METRICS.map((key) => row[key]),
      ...(dimension === 'Agent' ? [cost(row.costEstimate)] : [])].map(cell).join(' | ')} |`),
    ...(!groups.length ? ['', 'No usage records.'] : []),
  ];
  const rows = [
    `# Execution telemetry: ${report.change}`,
    '',
    `- Run: ${report.runId}`,
    `- Repository: ${report.repo}`,
    `- Benchmark: ${value(report.benchmark)}`,
    `- Recorded outcome: ${value(report.outcome)}`,
    `- Started / ended: ${report.startedAt} / ${value(report.endedAt)}`,
    `- Duration (ms): ${value(report.durationMs)}`,
    `- Decisions: ${report.counts.decision}; corrections: ${report.counts.correction}; human interventions: ${report.counts['human-intervention']}`,
    `- Usage source: ${report.usage.status === 'reported' ? report.usage.source : 'unavailable'}`,
    `- Imported call records: ${report.usage.importedCallCount}`,
    `- Platform-reported model calls: ${value(report.usage.reportedCallCount)}`,
    `- Input/output tokens: ${value(report.usage.totals.inputTokens)} / ${value(report.usage.totals.outputTokens)}`,
    `- Cache read/write tokens: ${value(report.usage.totals.cacheReadTokens)} / ${value(report.usage.totals.cacheWriteTokens)}`,
    `- Reasoning tokens: ${value(report.usage.totals.reasoningTokens)}`,
    `- Reported call time (ms): ${value(report.usage.totals.reportedDurationMs)}`,
    `- Reported AIU (nano units, not currency): ${value(report.usage.totals.totalNanoAiu)}`,
    `- Cost: ${cost(report.usage.costEstimate)}`,
    `- Reported models: ${report.usage.models.join(', ') || 'unavailable'}`,
    '',
    '## Agent usage and durations',
    '',
    ...breakdown('Agent', report.usage.byAgent, (row) => (
      row.unassigned ? null : report.agents.find((item) => item.agent === row.name)?.durationMs
    )),
    '',
    '## Stage usage and durations',
    '',
    ...breakdown('Stage', report.usage.byStage, (row) => row.durationMs),
    '',
    '## Usage by gate',
    '',
    ...breakdown('Gate', report.usage.byGate),
    '',
    '## Gates',
    '',
    '| Gate | Status | Outcome | Duration (ms) |',
    '|---|---|---|---:|',
    ...report.gates.map((gate) => `| ${[gate.gate, gate.status, gate.outcome, gate.durationMs].map(cell).join(' | ')} |`),
    ...(!report.gates.length ? ['', 'No gate results recorded.'] : []),
    '',
    '## Decisions, corrections and human interventions',
    '',
    ...[
      ...report.decisions.map((event) => `- Decision (${event.stage ?? 'stage unavailable'}): ${cell(event.note ?? 'summary unavailable')}`),
      ...report.corrections.map((event) => `- Correction cycle ${event.cycle ?? 'unavailable'} (${event.stage ?? 'stage unavailable'}): ${cell(event.note ?? event.outcome ?? 'reason unavailable')}`),
      ...report.humanInterventions.map((event) => `- Human intervention (${event.stage ?? 'stage unavailable'}): ${cell(event.note ?? 'summary unavailable')}`),
    ],
    ...(report.decisions.length + report.corrections.length + report.humanInterventions.length ? [] : ['- None recorded.']),
    '',
    '## Event timeline',
    '',
    '| Time | Event | Stage | Gate | Agent | Activity | Actor | Status | Outcome | Cycle | Duration (ms) | Note |',
    '|---|---|---|---|---|---|---|---|---|---:|---:|---|',
    ...report.events.map((event) => `| ${['at', 'kind', 'stage', 'gate', 'agent', 'activity', 'actor', 'status', 'outcome', 'cycle', 'durationMs', 'note']
      .map((key) => cell(event[key])).join(' | ')} |`),
    '',
    `Usage file: \`${report.file}\``,
    '',
  ];
  return rows.join('\n');
}

