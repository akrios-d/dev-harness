import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attributeUsage, parseUsage, uniqueRunSpans } from './frontend-telemetry/copilot-usage.mjs';
import { callLog, loadRunInputs, writeLoopCall } from './frontend-telemetry/run-inputs.mjs';
import { inventory } from './frontend-telemetry/run-inventory.mjs';
import { writeAttribution } from './frontend-telemetry/scope.mjs';
import { DEVIN_USAGE } from './frontend-telemetry/devin-collector.mjs';
import { detectDevin, devinRequests } from './frontend-telemetry/devin-sampling.mjs';
import { modelUsageRecords, parseNormalizedUsage } from './usage/normalized-records.mjs';
import { readDevinUsage } from './usage/devin-local.mjs';
import { activityPath, readActivity } from './execution-activity.mjs';
import { ensurePrivateDirectories, privateFile, readPrivateInput, readPrivateJson, writePrivateJson } from './private-store.mjs';
import { WORK_ID, workId } from './openspec.mjs';
import { dispatchDecision, pendingAction, withDispatchLock } from './telemetry-dispatch.mjs';
import { loadVisualMeasurement } from './telemetry-visual.mjs';

export const RUN_DIR = '.harness/run';
export const TELEMETRY_DIR = '.harness/runs';
export const USAGE_DROP = '.harness/copilot-otel.jsonl';
const METRICS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'totalNanoAiu', 'reportedDurationMs'];
const LABEL = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const RUN_OUTCOMES = ['PASS', 'PARTIAL', 'FAIL', 'BLOCKED'];
const PAIRED_KINDS = ['stage', 'agent', 'gate', 'person', 'dependency', 'tool', 'pipeline'];
const harnessRoot = fileURLToPath(new URL('../../', import.meta.url));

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

function telemetryLocation(root, runId) {
  if (!RUN_ID.test(runId ?? '')) fail('--run must be a short identifier');
  const relPath = `${RUN_DIR}/${runId}/state.json`;
  const { file } = privateFile(root, relPath);
  return { file, relPath };
}

function runSidecar(root, relPath, name) {
  return privateFile(root, relPath.replace(/state\.json$/, name)).file;
}

function save(recordInfo, telemetry, file, relPath) {
  ensurePrivateDirectories(recordInfo.root, relPath);
  ensurePrivateDirectories(recordInfo.root, recordInfo.relativePath);
  writePrivateJson(file, telemetry);
  const record = recordInfo.record;
  const refs = record.executionTelemetry?.runs ?? [];
  const next = refs.filter((item) => item.runId !== telemetry.run);
  next.push({
    runId: telemetry.run,
    file: relPath,
    status: telemetry.status,
    startedAt: telemetry.createdAt,
    endedAt: telemetry.finishedAt,
  });
  record.executionTelemetry = { ...(record.executionTelemetry ?? {}), runs: next };
  writePrivateJson(recordInfo.file, record);
}

function freshTelemetry(runId, at) {
  return {
    run: runId,
    createdAt: at,
    finishedAt: null,
    status: 'running',
    result: null,
    tasks: [],
    driver: { log: [] },
  };
}

function latestEvent(telemetry, kind, activity) {
  return telemetry.driver.log.findLast((event) => event.kind === kind && event.activity === activity);
}

function matchInterval(telemetry, kind, at, field) {
  const starts = telemetry.driver.log.filter((event) => event.kind === `${kind}-start` && Date.parse(event.at) <= at);
  const active = starts.filter((start) => !telemetry.driver.log.some((event) => (
    event.kind === `${kind}-end` && event.activity === start.activity && Date.parse(event.at) <= at
  )));
  return active.length === 1 ? { value: active[0][field], event: active[0], ambiguous: false } : { value: null, ambiguous: active.length > 1 };
}

function usageCall(span, telemetry, identity, windows) {
  const at = span.at;
  const stage = matchInterval(telemetry, 'stage', at, 'stage');
  let agent = matchInterval(telemetry, 'agent', at, 'agent');
  if (!agent.value && !agent.ambiguous) {
    const active = windows.filter((row) => row.kind === 'agent' && row.ms != null && Date.parse(row.at) <= at && Date.parse(row.at) + row.ms > at);
    if (active.length === 1) agent = { value: active[0].name, event: active[0], ambiguous: false };
    else if (active.length > 1) agent = { value: null, ambiguous: true };
  }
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
    agentSource: agent.value ? agent.event?.action
      ? agent.event.timeSource === 'subagent hooks' ? 'subagent hook interval' : 'dispatch window'
      : 'recorded agent interval' : agentName ? 'agent name on the span' : null,
    attempt: agent.event?.attempt ?? null,
    ...(agent.event?.action ? { action: agent.event.action } : {}),
    taskId: agent.event?.taskId ?? null,
    context: span.context ?? null,
    fixed: span.fixed ?? null,
    limit: span.limit ?? null,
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

function totalMetrics(calls, sum = sumMetric) {
  return Object.fromEntries(METRICS.map((key) => [key, sum(calls, key)]));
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
  const { file, relPath } = telemetryLocation(base, runId);
  if (existsSync(file)) fail(`run already exists: ${runId}`);
  const benchmarkId = label(benchmark, '--benchmark', true);
  const telemetry = freshTelemetry(runId, atIso);
  const metadata = runSidecar(base, relPath, 'open-spec.json');
  ensurePrivateDirectories(base, relPath);
  writePrivateJson(metadata, { identity: recordInfo.identity, benchmark: benchmarkId });
  save(recordInfo, telemetry, file, relPath);
  return { file: relPath, activityFile: activityPath(relPath), runId, startedAt: atIso };
}

export function recordDriverCall({ root = process.cwd(), recordPath, runId, startedAt, decision, done = null, at, visualReport, packets = [] }) {
  const base = resolve(root);
  const record = recordFile(base, recordPath);
  const { relPath } = loadRun(base, record.identity, runId, { matchContractVersion: false });
  const dir = posix.dirname(relPath);
  return withDispatchLock(base, dir, (calls) => {
    const { telemetry } = loadRun(base, record.identity, runId, { matchContractVersion: false });
    if (telemetry.finishedAt) throw new Error(`run ${runId} is already closed`);
    const began = iso(startedAt);
    const ended = iso(at ?? new Date().toISOString());
    if (began < telemetry.createdAt || ended < began || (calls.length && ended < calls.at(-1).at)) {
      throw new Error('driver call timestamps are out of order');
    }
    const measurement = visualReport ? loadVisualMeasurement(base, visualReport) : null;
    const next = dispatchDecision(base, dir, record.identity, decision, calls, done, measurement, packets);
    recordLoop(base, dir, telemetry, calls, next, { startedAt: began, at, done });
    return { ...next.action,
      ...(next.dispatches ? { dispatches: next.dispatches.map(({ fingerprints, ...dispatch }) => dispatch) } : {}),
      repeated: next.repeated };
  });
}

function recordLoop(base, dir, telemetry, calls, next, { startedAt, at, done }) {
  const pinned = calls.findLast((call) => call.devinAfter?.length)?.devinAfter;
  let devin;
  let requests;
  try {
    devin = detectDevin(base, pinned);
    requests = devinRequests(devin, pinned, Date.parse(telemetry.createdAt));
  } catch (error) {
    console.error(`execution-telemetry: cannot read local Devin counters (${error.code ?? 'invalid data'})`);
    devin = { status: 'unreadable' };
  }
  writeLoopCall(base, dir, {
    startedAt, at: at ? iso(at) : new Date().toISOString(), done, choice: null, reopen: false, request: false,
    ...next, refused: 0, ran: [],
    devinAfter: devin.samples, devinStatus: devin.status,
    ...(requests?.length ? { devinRequests: requests } : {}),
  });
}

export function recordEvent({ root = process.cwd(), recordPath, runId, kind, at = new Date().toISOString(), ...input }) {
  const base = resolve(root);
  const recordInfo = recordFile(base, recordPath);
  const { file, relPath, telemetry } = loadRun(base, recordInfo.identity, runId);
  const events = telemetry.driver.log;
  if (telemetry.finishedAt) fail(`run ${runId} is already closed`);
  if (events.length >= 10000) fail('run event limit reached');
  const atIso = iso(at);
  const time = Date.parse(atIso);
  const start = Date.parse(telemetry.createdAt);
  if (time < start) fail('event timestamp is before run start');
  if (kind === 'run-end') {
    return withDispatchLock(base, posix.dirname(relPath), (calls) => {
      const { telemetry: current } = loadRun(base, recordInfo.identity, runId);
      if (current.finishedAt) fail(`run ${runId} is already closed`);
      const lastCall = calls.at(-1)?.at;
      if (lastCall && atIso < lastCall) fail('run-end timestamp is before the latest driver call');
      const currentEvents = current.driver.log;
      if (currentEvents.some((event) => time < Date.parse(event.at))) fail('run-end timestamp is before the latest event');
      const outcome = label(input.outcome, '--outcome', true)?.toUpperCase() ?? null;
      if (outcome != null && !RUN_OUTCOMES.includes(outcome)) fail('run outcome must be PASS, PARTIAL, FAIL or BLOCKED');
      const open = currentEvents.filter((event) => event.kind.endsWith('-start')).filter((event) => (
        !currentEvents.some((candidate) => candidate.kind === event.kind.replace('-start', '-end') && candidate.activity === event.activity)
      ));
      if (open.length) fail(`cannot end run with open activities: ${open.map((event) => event.activity).join(', ')}`);
      current.finishedAt = atIso;
      current.status = 'done';
      current.result = outcome;
      save(recordFile(base, recordPath), current, file, relPath);
      return { runId, endedAt: atIso, durationMs: time - start };
    });
  }

  const validKinds = [...PAIRED_KINDS.flatMap((kind) => [`${kind}-start`, `${kind}-end`]), 'decision', 'gate', 'correction', 'human-intervention'];
  if (!validKinds.includes(kind)) fail(`unsupported event kind: ${kind}`);
  const stage = label(input.stage, '--stage');
  const gate = label(input.gate, '--gate', !kind.startsWith('gate'));
  const action = label(input.action, '--action', true);
  if (action && (!['gate', 'gate-end'].includes(kind) ||
      pendingAction(callLog(base, posix.dirname(relPath)))?.action.id !== action)) {
    fail('--action must link a gate result to the current pending action');
  }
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
  const hasDispatch = ['task', 'attempt', 'brief-chars', 'packet-chars', 'task-chars'].some((key) => input[key] != null);
  if (hasDispatch && kind !== 'agent-start') fail('dispatch metadata belongs to agent-start');
  const count = (key, minimum = 0) => {
    const value = input[key];
    if (value == null) return null;
    if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < minimum) {
      fail(`--${key} must be an integer of at least ${minimum}`);
    }
    return Number(value);
  };
  const taskId = hasDispatch ? label(input.task, '--task') : null;
  if (taskId && !/^[A-Za-z0-9][A-Za-z0-9._-]*:[A-Za-z0-9][A-Za-z0-9._-]*$/.test(taskId)) fail('--task must use screen:step');
  const attempt = count('attempt', 1);
  const exit = count('exit');
  if (exit != null && !['gate', 'gate-end'].includes(kind)) fail('--exit belongs to gate results');
  if (hasDispatch && attempt == null) fail('--attempt is required for a task dispatch');
  const [brief, packet, task] = ['brief-chars', 'packet-chars', 'task-chars'].map((key) => count(key));
  const measured = [brief, packet, task].every((value) => value != null);
  if (!measured && [brief, packet, task].some((value) => value != null)) fail('supply all three dispatch character measurements, or omit all three');
  if (measured && !Number.isSafeInteger(brief + packet + task)) fail('dispatch character total exceeds the safe integer range');
  const dispatch = hasDispatch ? { taskId, attempt, ...(measured ? { input: { brief, packet, task, total: brief + packet + task } } : {}) } : {};
  let durationMs = null;

  if (kind.endsWith('-start')) {
    if (events.some((event) => event.kind === kind && event.activity === activity)) fail(`activity already started: ${activity}`);
  }
  if (kind.endsWith('-end')) {
    const category = kind.slice(0, -4);
    const startEvent = latestEvent(telemetry, `${category}-start`, activity);
    if (!startEvent || events.some((event) => event.kind === kind && event.activity === activity)) fail(`no open ${category} activity: ${activity}`);
    if (startEvent.stage !== stage || startEvent[category] !== { stage, agent, gate }[category]) fail(`end labels do not match start for ${activity}`);
    if (Date.parse(startEvent.at) > time) fail('activity end is before its start');
    durationMs = time - Date.parse(startEvent.at);
  }
  events.push({
    id: `event-${events.length + 1}`, at: atIso, kind, actor, stage, gate, agent, activity,
    outcome, status, cycle, durationMs, note, ...(action ? { action } : {}), ...(exit != null ? { exit } : {}), ...dispatch,
  });
  if (kind === 'agent-start' && taskId) {
    const [id, step] = taskId.split(':');
    const task = telemetry.tasks.find((entry) => entry.taskId === taskId);
    const next = { taskId, id, step: step ?? stage, agent, status: 'running', startedAt: atIso, finishedAt: null };
    if (task) Object.assign(task, next);
    else telemetry.tasks.push(next);
  } else if (kind === 'agent-end') {
    const startEvent = latestEvent(telemetry, 'agent-start', activity);
    const task = telemetry.tasks.find((entry) => entry.taskId === startEvent?.taskId);
    if (task && task.startedAt === startEvent.at) {
      task.status = [status, outcome].some((value) => /^(fail|failed|no-go|blocked|error|interrupted)$/i.test(value)) ? 'failed' : 'done';
      task.finishedAt = atIso;
    }
  }
  save(recordInfo, telemetry, file, relPath);
  return { runId, eventId: `event-${events.length}`, kind, at: atIso, durationMs };
}

function importUsage({ root = process.cwd(), recordPath, runId, tariff: tariffPath = null, at = new Date().toISOString() }, source, load) {
  const base = resolve(root);
  const { relPath, telemetry, metadata } = resolveRun(base, recordPath, runId);
  if (telemetry.finishedAt == null) fail('usage import requires a closed run (run-start and run-end events)');
  const file = runSidecar(base, relPath, source === 'normalized-assistant-usage' ? 'normalized-usage.json' : 'usage.json');
  if (existsSync(file)) fail('usage was already imported for this run; start a new run to avoid duplicate attribution');
  const usage = projectUsage(base, relPath, telemetry, metadata.identity, source, load, { tariffPath, at });
  ensurePrivateDirectories(base, relPath);
  writePrivateJson(file, usage);
  return {
    runId, importedCallCount: usage.calls.length,
    reportedCallCount: usage.calls.length || null,
    usageStatus: usage.status, costStatus: usage.costEstimate.status,
  };
}

function projectUsage(root, relPath, telemetry, identity, source, load, { tariffPath = null, at = new Date().toISOString() } = {}) {
  const runStart = Date.parse(telemetry.createdAt);
  const runEnd = telemetry.finishedAt ? Date.parse(telemetry.finishedAt) : Date.parse(at);
  const { records, digest = null, operations = [], spans } = load(runStart, runEnd);
  const { windows } = loadRunInputs(root, posix.dirname(relPath), telemetry);
  const calls = records.filter((row) => row.at >= runStart && row.at <= runEnd)
    .map((row) => usageCall(row, telemetry, identity, windows));
  if (calls.length > 5000) fail('usage import exceeds the 5000-call limit');
  const tariff = tariffPath ? tariffData(tariffPath) : null;
  return {
    status: calls.length ? 'reported' : 'unavailable',
    source: calls.length ? source : null,
    importedAt: iso(at),
    imports: [{ source, importedCallCount: calls.length, sourceDigest: digest }],
    calls,
    operations,
    spans,
    tariff,
    costEstimate: estimateCost(calls, tariff),
  };
}

function loadExport(file, parse) {
  const raw = readFileSync(file);
  return { records: parse(raw.toString('utf8')), digest: createHash('sha256').update(raw).digest('hex') };
}

export function importCopilotOtel(options) {
  return importUsage(options, 'copilot-otel', (from, to) => copilotRecords(readFileSync(options.file), options.runId, from, to));
}

function copilotRecords(raw, runId, from, to) {
  const digest = createHash('sha256').update(raw).digest('hex');
  const selected = uniqueRunSpans(parseUsage(raw.toString()), runId, from, to);
  if (selected.length > 20000) fail('usage import exceeds the 20000-span limit');
  const valid = (value) => Number.isFinite(value) && value >= 0 ? value : null;
  const roleOf = (value) => typeof value === 'string' && LABEL.test(value) ? value : null;
  const { operations } = attributeUsage({ spans: selected, from, to, roleOf });
  const spanKey = (span, id) => JSON.stringify([span.trace, id]);
  const parents = new Map(selected.filter((span) => span.id).map((span) => [spanKey(span, span.id), span]));
  const agentFor = (span) => {
    for (let parent = parents.get(spanKey(span, span.parent)), depth = 0; parent && depth < 64;
      parent = parents.get(spanKey(parent, parent.parent)), depth++) {
      if (parent.op === 'invoke_agent' && roleOf(parent.agent)) return roleOf(parent.agent);
    }
    return roleOf(span.agent);
  };
  const records = selected.filter((span) => span.op === 'chat' && (valid(span.input) != null || valid(span.output) != null)).map((span) => ({
    at: span.start, agent: agentFor(span), model: span.model,
    inputTokens: valid(span.input), outputTokens: valid(span.output),
    cacheReadTokens: valid(span.cacheRead), cacheWriteTokens: valid(span.cacheWrite), reasoningTokens: valid(span.reasoning),
    context: valid(span.context), fixed: valid(span.fixed), limit: valid(span.limit),
  }));
  return { records, digest, operations, spans: selected.length };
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

function groupCalls(calls, field, names = [], tariff = null, sum) {
  const groups = new Map(names.map((name) => [name, []]));
  for (const call of calls) {
    const key = call[field] ?? null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(call);
  }
  return [...groups].map(([name, group]) => ({
    name: name ?? 'unassigned', ...(name == null ? { unassigned: true } : {}),
    calls: group.length || null, ...totalMetrics(group, sum),
    ...(field === 'agent' ? {
      costEstimate: estimateCost(group, tariff),
      models: [...new Set(group.map((call) => call.model).filter(Boolean))],
      how: name == null ? ['unassigned'] : [...new Set(group.map((call) => call.agentSource ?? 'recorded attribution'))],
      attribution: group.length && group.every((call) => call.agentSource === 'agent name on the span') ? 'named' : 'inferred',
    } : {}),
  }));
}

function durations(telemetry, kind, field) {
  return telemetry.driver.log.filter((event) => event.kind === `${kind}-end` && event.durationMs != null).map((event) => ({
    name: event[field] ?? 'unassigned', durationMs: event.durationMs,
  }));
}

export function buildReport({ root = process.cwd(), recordPath, runId, usageFile, probeDevin }) {
  const base = resolve(root);
  const { relPath, telemetry, metadata } = resolveRun(base, recordPath, runId);
  ensurePrivateDirectories(base, relPath);
  return projectReport(base, telemetry, metadata, relPath, usageFile, probeDevin);
}

function resolveRun(root, recordPath, runId) {
  if (recordPath != null) return loadRun(root, recordFile(root, recordPath).identity, runId);
  const { relPath } = telemetryLocation(root, runId);
  const { identity } = readPrivateJson(runSidecar(root, relPath, 'open-spec.json'), 'OpenSpec run metadata');
  return loadRun(root, identity, runId);
}

export function loadRun(root, record, runId, { matchContractVersion = true } = {}) {
  const identity = recordIdentity(record);
  const { file, relPath } = telemetryLocation(root, runId);
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) fail(`no regular telemetry file for run ${runId}; start it first`);
  const telemetry = readTelemetry(file, runId);
  const metadata = readPrivateJson(runSidecar(root, relPath, 'open-spec.json'), 'OpenSpec run metadata');
  const stored = recordIdentity(metadata.identity);
  if (stored.change !== identity.change || stored.repo !== identity.repo
    || (matchContractVersion && stored.contractVersion !== identity.contractVersion)) {
    fail('run-record identity does not match telemetry');
  }
  return { file, relPath, telemetry, metadata };
}

function readTelemetry(file, runId) {
  const telemetry = readPrivateJson(file, 'telemetry');
  if (telemetry.run !== runId || !Array.isArray(telemetry.driver?.log)) fail('run state or run id mismatch');
  return telemetry;
}

function runEntries(root) {
  const dir = resolve(root, RUN_DIR);
  if (!lstatSync(dir, { throwIfNoEntry: false })) return [];
  privateFile(root, `${RUN_DIR}/.check`);
  return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()
    && RUN_ID.test(entry.name)).flatMap(({ name }) => {
      const { file, relPath } = telemetryLocation(root, name);
      if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return [];
      const telemetry = readTelemetry(file, name);
      const metadata = readPrivateJson(runSidecar(root, relPath, 'open-spec.json'), 'OpenSpec run metadata');
      return [{ name, relPath, telemetry, metadata, modified: lstatSync(file).mtimeMs }];
    });
}

export function latestRun(root) {
    return runEntries(root).sort((a, b) => b.modified - a.modified)[0]?.name;
}

export function listReports(root) {
    return runEntries(root).map(({ relPath, telemetry, metadata }) => projectReport(root, telemetry, metadata, relPath));
}

function projectReport(root, telemetry, { identity, benchmark }, relPath, usageExport, probeDevin) {
  const events = telemetry.driver.log;
  const inputs = loadRunInputs(root, posix.dirname(relPath), telemetry, probeDevin);
  const usageFile = runSidecar(root, relPath, 'usage.json');
  const imported = existsSync(usageFile) ? readPrivateJson(usageFile, 'run usage') : null;
  const diagnosticOnly = imported?.imports?.[0]?.source === 'normalized-assistant-usage';
  const diagnosticFile = runSidecar(root, relPath, 'normalized-usage.json');
  const devinPath = `${posix.dirname(relPath)}/${DEVIN_USAGE}`;
  const readNative = !usageExport && (!imported || diagnosticOnly);
  const devinRaw = readNative ? readPrivateInput(root, devinPath) : null;
  const local = inputs.devinRequests.length > 0 ? JSON.stringify(inputs.devinRequests) : null;
  const devin = devinRaw != null || !!inputs.devin || inputs.devinConnected || imported?.source === 'devin-local';
  const raw = usageExport ? readFileSync(usageExport) : readNative ? devinRaw ?? local
    ?? (devin ? null : readPrivateInput(root, USAGE_DROP)) : null;
  const source = usageExport ? posix.basename(usageExport.replaceAll('\\', '/')) : devinRaw != null ? devinPath
    : local != null ? 'local request metrics' : USAGE_DROP;
  const storedUsage = raw != null ? projectUsage(root, relPath, telemetry, identity, source,
    (from, to) => copilotRecords(raw, telemetry.run, from, to))
    : imported ?? (existsSync(diagnosticFile) ? readPrivateJson(diagnosticFile, 'normalized run usage')
      : { status: 'unavailable', source: null, calls: [] });
  const missingSource = raw != null ? `${source}: no model call inside this run's time` : null;
  const observed = readActivity(root, relPath, telemetry);
  const ids = [...(telemetry.ids ?? []), ...inputs.windows.flatMap(({ taskId }) => taskId ? [taskId.split(':')[0]] : [])];
  inputs.inventory = inventory(root, harnessRoot, { ...telemetry, ids });
  const guardFile = runSidecar(root, relPath, 'change-guard.json');
  const baseline = existsSync(guardFile) ? readPrivateJson(guardFile, 'change guard').baseline?.files : null;
  inputs.filesByAgent = writeAttribution(root, inputs.windows.filter((row) => row.taskId), baseline);
  const eventCounts = Object.fromEntries(['decision', 'correction', 'human-intervention'].map((kind) => [kind, events.filter((event) => event.kind === kind).length]));
  const gates = events.filter((event) => event.kind === 'gate' || event.kind === 'gate-end').map((event) => ({
    gate: event.gate, status: event.status, outcome: event.outcome, durationMs: event.durationMs, at: event.at,
  }));
  const stageTimes = durations(telemetry, 'stage', 'stage');
  const stages = groupCalls(storedUsage.calls, 'stage', [...new Set(stageTimes.map((row) => row.name))]).map((row) => {
    const times = row.unassigned ? [] : stageTimes.filter((item) => item.name === row.name);
    return { ...row, durationMs: sumMetric(times, 'durationMs') };
  });
  const totals = totalMetrics(storedUsage.calls);
  // Frontend token tables total the available counters. The profile still
  // checks each metered request before publishing a total to metrics.zip.
  const sumReported = (calls, key) => calls.reduce((n, call) => n + (call[key] ?? 0), 0);
  const usage = {
    status: storedUsage.status,
    source: storedUsage.source,
    tool: devin ? 'devin' : 'copilot',
    dropAt: resolve(root, devin ? devinPath : USAGE_DROP),
    missingSource,
    importedCallCount: storedUsage.calls.length,
    reportedCallCount: storedUsage.status === 'reported' ? storedUsage.calls.length : null,
    models: [...new Set(storedUsage.calls.map((call) => call.model).filter(Boolean))],
    totals,
    sharedTotals: totalMetrics(storedUsage.calls, sumReported),
    sharedByAgent: groupCalls(storedUsage.calls, 'agent', [], null, sumReported),
    byStage: stages,
    byGate: groupCalls(storedUsage.calls, 'gate', [...new Set(gates.map((row) => row.gate))]),
    byAgent: groupCalls(storedUsage.calls, 'agent',
      [...new Set(events.filter((event) => event.kind === 'agent-start').map((event) => event.agent))],
      storedUsage.tariff),
    metering: storedUsage.calls.map((call) => ({
      agent: call.agent ?? 'unassigned', at: Date.parse(call.at), attempt: call.attempt ?? null,
      action: call.action,
      ...(call.taskId ? { taskId: call.taskId } : {}),
      how: call.agentSource ?? (call.agent ? 'recorded attribution' : 'unassigned'),
      cacheRead: call.cacheReadTokens, model: call.model, input: call.inputTokens, output: call.outputTokens,
      context: call.context ?? null, fixed: call.fixed ?? null, limit: call.limit ?? null, usd: null,
    })),
    operations: storedUsage.operations ?? [],
    spans: storedUsage.spans,
    costEstimate: storedUsage.costEstimate ?? { status: 'unavailable', amount: null, currency: null, effectiveDate: null },
  };
  return {
    runId: telemetry.run,
    file: relPath,
    change: identity.change,
    tasks: telemetry.tasks,
    inputs,
    repo: identity.repo,
    contractVersion: identity.contractVersion,
    benchmark,
    outcome: telemetry.result,
    startedAt: telemetry.createdAt,
    endedAt: telemetry.finishedAt,
    durationMs: telemetry.finishedAt ? Date.parse(telemetry.finishedAt) - Date.parse(telemetry.createdAt) : null,
    counts: { ...eventCounts, gates: gates.length, failedGates: gates.filter((gate) => ['fail', 'no-go', 'blocked'].includes(gate.status)).length },
    gates,
    stages: [...new Set(events.filter((event) => event.kind === 'stage-end').map((event) => event.stage))].map((stage) => ({
      stage,
      durationMs: durations(telemetry, 'stage', 'stage').filter((event) => event.name === stage).reduce((sum, event) => sum + event.durationMs, 0),
    })),
    agents: [...new Set(events.filter((event) => event.kind === 'agent-end').map((event) => event.agent))].map((agent) => ({
      agent,
      durationMs: durations(telemetry, 'agent', 'agent').filter((event) => event.name === agent).reduce((sum, event) => sum + event.durationMs, 0),
    })),
    decisions: events.filter((event) => event.kind === 'decision'),
    corrections: events.filter((event) => event.kind === 'correction'),
    humanInterventions: events.filter((event) => event.kind === 'human-intervention'),
    events: [...events, ...observed].sort((a, b) => a.at.localeCompare(b.at)),
    usage,
  };
}

