import { platform, release } from 'node:os';
import { readFileSync } from 'node:fs';
import { profile } from './frontend-telemetry/insights.mjs';
export { renderLog as renderTaskLog } from './frontend-telemetry/task-log-render.mjs';

const failure = /^(fail|failed|no-go|blocked|error|interrupted)$/i;
const agentDisplay = (role) => role === 'lead' ? 'Harness Lead' : role;

function harnessVersion() {
  const read = (name) => {
    try {
      return readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }
  };
  return /^## (\d+\.\d+\.\d+)/m.exec(read('CHANGELOG.md') ?? '')?.[1]
    ?? JSON.parse(read('package.json') ?? '{}').version ?? '?';
}

const pairing = {
  'agent-start': 'agent-end', 'gate-start': 'gate-end',
  'stage-start': 'stage-end', 'observed-start': 'observed-end',
  'person-start': 'person-end', 'dependency-start': 'dependency-end',
  'tool-start': 'tool-end', 'pipeline-start': 'pipeline-end',
};
const pairKey = (kind, event) => `${kind}:${event.observationId ?? event.activity}`;

function activities(events, partial) {
  const ends = new Map(events.filter((e) => Object.values(pairing).includes(e.kind)).map((e) => [pairKey(e.kind, e), e]));
  return events.flatMap((event) => {
    const { kind, at } = event;
    if (kind === 'run-start' || kind === 'run-end' || Object.values(pairing).includes(kind)) return [];
    const paired = pairing[kind];
    const end = paired ? ends.get(pairKey(paired, event)) : event;
    const ms = end?.durationMs ?? null;
    const status = !end ? (partial ? (kind === 'agent-start' ? 'waiting' : 'running') : 'interrupted')
      : [end.status, end.outcome].some((value) => failure.test(value ?? '')) ? 'error'
        : kind === 'agent-start' ? 'returned' : end.status === 'skipped' ? 'skipped' : 'ok';
    const [category, name] = kind === 'agent-start' ? ['agent', event.agent]
      : kind.startsWith('gate') ? ['check', event.gate]
        : kind === 'observed-start' ? [event.actor, event.activity]
          : kind === 'person-start' || ['decision', 'human-intervention'].includes(kind) ? ['person', event.stage]
            : /^(dependency|tool|pipeline)-start$/.test(kind) ? [kind.slice(0, -6), event.activity]
              : ['driver', event.stage ?? kind];
    const outcome = status === 'error' || status === 'interrupted' ? 'FAIL'
      : status === 'waiting' ? 'not returned' : status === 'returned' ? 'returned' : end?.outcome ?? status;
    return [{ kind: category, name, at, ms, status, outcome, observed: kind === 'observed-start',
      taskId: event.taskId, attempt: event.attempt, input: event.input,
      what: event.taskId ? `${event.taskId} attempt ${event.attempt}` : kind === 'correction' ? `Correction cycle ${event.cycle}: ${name}` : name }];
  });
}

export function timelineRows(report) {
  const explicit = activities(report.events, !report.endedAt);
  const marked = new Set(explicit.filter((row) => row.taskId).map((row) => `${row.taskId}:${row.attempt}`));
  const windows = (report.inputs?.windows ?? []).filter((row) => !row.taskId || !marked.has(`${row.taskId}:${row.attempt}`));
  return [...explicit.map((row) => {
    const task = row.taskId && report.inputs?.tasks.get(`${row.taskId}:${row.attempt}`);
    return task ? { ...row, task: task.file, fixSource: task.fix } : row;
  }), ...windows].sort((a, b) => a.at.localeCompare(b.at));
}

function tokensFor(usage) {
  if (usage.source === 'normalized-assistant-usage') return { available: false, source: null, dropAt: usage.dropAt };
  if (!usage.reportedCallCount) return { available: false, source: usage.missingSource ?? null, dropAt: usage.dropAt };
  const metrics = (row) => ({
    input: row.inputTokens, output: row.outputTokens, cacheRead: row.cacheReadTokens,
    cacheWrite: row.cacheWriteTokens, reasoning: row.reasoningTokens,
  });
  const perAgent = (usage.sharedByAgent ?? usage.byAgent).filter((row) => row.calls != null).map((row) => ({
    agent: row.name, calls: row.calls, ...metrics(row),
    models: row.models, how: row.how, attribution: row.attribution,
  }));
  return {
    available: true, source: usage.source, metering: usage.metering, operations: usage.operations ?? [], spans: usage.spans ?? null,
    calls: usage.reportedCallCount, perAgent, total: { calls: usage.reportedCallCount, ...metrics(usage.sharedTotals ?? usage.totals) },
  };
}

function elapsed(rows) {
  const intervals = rows.filter((row) => row.ms != null).sort((a, b) => a.t - b.t);
  if (!intervals.length || intervals.length !== rows.length) return null;
  let length = 0;
  let end = intervals[0].t;
  for (const { t, ms } of intervals) {
    length += Math.max(0, t + ms - Math.max(t, end));
    end = Math.max(end, t + ms);
  }
  return length;
}

export function buildTaskLog(report, generatedAt = new Date().toISOString()) {
  const partial = !report.endedAt;
  const start = Date.parse(report.startedAt);
  const end = report.endedAt ?? [report.inputs?.lastCall, report.events.at(-1)?.at, report.startedAt].filter(Boolean).sort().at(-1);
  const wallMs = Date.parse(end) - start;
  const rows = timelineRows(report);
  const timeline = rows.filter((row) => !row.observed).map((row) => {
    const t = Date.parse(row.at);
    const fix = row.fixSource ? {
      source: row.fixSource, failed: 'Details withheld', byPerson: row.fixSource === 'request',
      closed: row.status === 'error' ? false : null,
      closedBy: row.status === 'error' ? 'Recorded failure' : null,
    } : undefined;
    if (row.kind === 'agent' && row.action) return {
      t, kind: 'agent', who: agentDisplay(row.name), whoId: row.name, role: row.name,
      what: row.what, taskId: row.taskId, attempt: row.attempt, action: row.action, task: row.task,
      tier: row.tier, model: row.model, escalated: row.escalated, modelSource: row.modelSource,
      ms: row.ms, timeSource: row.timeSource, outcome: row.outcome,
      ...(row.checkId ? { exit: row.exit, checkId: row.checkId, checkAt: row.checkAt, diagnostic: row.diagnostic } : {}),
      input: row.input, fix, at: row.at, offsetMs: t - start,
    };
    if (row.kind === 'person' && row.action) return {
      t, kind: 'person', who: 'person', step: row.name, action: row.action, decision: row.decision,
      what: row.what, ms: row.ms, outcome: row.outcome, at: row.at, offsetMs: t - start,
    };
    return {
      t, kind: row.kind, who: row.kind === 'agent' ? agentDisplay(row.name) : row.kind,
      ...(row.kind === 'agent' ? { whoId: row.name, role: row.name } : { step: row.name }),
      what: row.what, taskId: row.taskId, attempt: row.attempt, ms: row.ms, outcome: row.outcome, input: row.input,
      action: row.action, decision: row.decision, task: row.task, fix,
      ...(row.kind === 'agent' ? { tier: row.tier, model: row.model, escalated: row.escalated,
        modelSource: row.modelSource ?? null, timeSource: row.timeSource ?? 'recorded activity' } : {}),
      ...(row.checkId ? { checkId: row.checkId, checkAt: row.checkAt, exit: row.exit, diagnostic: row.diagnostic } : {}),
      at: row.at, offsetMs: t - start,
    };
  }).sort((a, b) => a.t - b.t || Number(a.kind === 'agent') - Number(b.kind === 'agent'));
  const agentRows = timeline.filter((row) => row.kind === 'agent');
  const agents = [...new Set(agentRows.map((row) => row.role))].map((role) => {
    const mine = agentRows.filter((row) => row.role === role);
    const inputs = mine.filter((row) => row.input);
    const tasks = mine.filter((row) => row.taskId).map((row) => ({
      taskId: row.taskId, attempt: row.attempt, file: row.task ?? null, ms: row.ms, fix: !!row.fix,
    }));
    return {
      role, display: agentDisplay(role), ms: mine.every((row) => row.ms != null) ? mine.reduce((sum, row) => sum + row.ms, 0) : null,
      dispatches: tasks.length === mine.length ? tasks.length : null, tasks,
      files: report.inputs?.filesByAgent?.get(role) ?? { source: 'unavailable', locks: [], written: null },
      input: {
        max: inputs.length === mine.length ? Math.max(...inputs.map((row) => row.input.total)) : null,
        total: inputs.length === mine.length ? inputs.reduce((sum, row) => sum + row.input.total, 0) : null,
        perDispatch: inputs.map(({ taskId, attempt, input }) => ({ taskId, attempt, ...input })),
      }, gates: mine.flatMap((row) => {
        const check = report.events.find((event) => event.id === row.checkId);
        return check?.exit == null ? [] : [{ task: row.taskId, step: check.gate, exit: check.exit, at: check.at }];
      }),
    };
  });
  const fixCycles = [...new Set(agentRows.filter((row) => row.fix).map((row) => row.taskId))].map((taskId) => {
    const fixes = agentRows.filter((row) => row.taskId === taskId && row.fix);
    const first = fixes[0];
    const last = fixes.at(-1);
    return { taskId, owner: last.role, source: first.fix.source, what: first.fix.failed, rounds: fixes.length,
      closed: last.fix.closed, closedBy: last.fix.closedBy, ms: elapsed(fixes), sameFailureTwice: null,
      attempts: fixes.map(({ attempt, fix, ms }) => ({ attempt, failed: fix.failed, closed: fix.closed, closedBy: fix.closedBy, ms })) };
  });
  const callCount = report.inputs?.callCount ?? null;
  const pending = partial && report.inputs?.pending;
  const hasCalls = callCount != null;
  const dispatchWindows = rows.filter((row) => row.dispatchAt).map((row) => ({ t: Date.parse(row.dispatchAt), ms: row.dispatchMs }));
  const agentsMs = dispatchWindows.length ? elapsed(dispatchWindows) : elapsed(agentRows) ?? (hasCalls && !agentRows.length ? 0 : null);
  const personMs = elapsed(timeline.filter((row) => row.kind === 'person' && row.ms != null)) ?? (hasCalls ? 0 : null);
  const scripts = rows.filter((row) => ['pipeline', 'tool'].includes(row.kind) && row.ms != null);
  const scriptsMs = elapsed(scripts.map((row) => ({ t: Date.parse(row.at), ms: row.ms }))) ?? (hasCalls ? 0 : null);
  return {
    schema: 1, run: report.runId, generatedAt, partial,
    flow: { tasks: (report.tasks ?? []).map(({ step, status }) => ({ step, status })),
      pending: pending ? { type: pending.type, step: pending.step } : null },
    header: {
      request: null, playbook: null, result: partial ? pending ? `open: stopped at ${pending.type} (${pending.step}) ${pending.id}` : 'open' : report.outcome,
      start: report.startedAt, end, wallMs, calls: callCount, callsSource: callCount == null ? null : 'loop-calls.jsonl',
      dispatches: (hasCalls || agentRows.length) && agentRows.every((row) => row.taskId) ? agentRows.length : null,
      dispatchActions: report.inputs?.dispatchActions ?? null,
      tool: report.usage.tool, harness: harnessVersion(), node: process.version, os: `${platform()} ${release()}`,
    },
    inventory: { ...(report.inputs?.inventory ?? { skills: [], components: null }), duplicateChars: report.inputs?.duplicateChars ?? null,
      missing: agentRows.length ? agentRows.filter((row) => !row.input).length : null },
    ...(report.inputs?.devin ? { devin: report.inputs.devin } : {}),
    ...(report.inputs?.devinStatus ? { devinStatus: report.inputs.devinStatus } : {}),
    timeline, agents, fixCycles, rounds: report.inputs?.rounds ?? {},
    time: {
      wallMs, agentsMs, scriptsMs, personMs,
      otherMs: [agentsMs, scriptsMs, personMs].every(Number.isFinite) ? Math.max(0, wallMs - agentsMs - scriptsMs - personMs) : null,
      pipelineMs: elapsed(timeline.filter((row) => row.kind === 'pipeline')) ?? (hasCalls ? 0 : null),
      longest: timeline.filter((row) => row.ms != null).sort((a, b) => b.ms - a.ms).slice(0, 5)
        .map(({ who, whoId, what, ms, offsetMs }) => ({ who: whoId ?? who, what, ms, offsetMs })),
    },
    tokens: tokensFor(report.usage), operations: report.usage.operations ?? [], look: [],
  };
}

export const serializeTaskLog = (log) => `${JSON.stringify(log, null, 2)}\n`;

export function eventCsv(report) {
  const { rows: main, activity } = dashboardData(report);
  const rows = [...main, ...activity].sort((a, b) => (
    Date.parse(b.at) - Date.parse(a.at)
  ));
  const quote = (value) => `"${String(value ?? '').replace(/^[=+@-]/, "'$&").replaceAll('"', '""')}"`;
  return ['time,kind,name,ms,status', ...rows.map(({ at, kind, name, ms, status }) => [at, kind, name, ms, status].map(quote).join(','))].join('\r\n');
}

export function dashboardData(report, log = buildTaskLog(report)) {
  const { start, end, wallMs, calls, dispatches, result } = log.header;
  const events = timelineRows(report);
  const project = ({ kind, name, at, ms, attempt, taskId, input, status, timeSource, action, decision, checkId, checkAt, exit, diagnostic }) => (
    { kind, name, at, ms, attempt, source: timeSource, action, taskId, decision, checkId, diagnostic, checkAt, exit,
      input: input && { brief: input.brief, packet: input.packet, task: input.task, total: input.total },
      status });
  const rows = events.filter((row) => !row.observed).map(project);
  for (const { kind, index, parentIndex, containerIndex, name, parent, at, ms, status } of log.operations ?? []) {
    if (Number.isFinite(at) && Math.abs(at) <= 8640000000000000) {
      rows.push({ kind, index, parentIndex, containerIndex,
        name: kind === 'skill' && !log.inventory?.skills?.some((skill) => skill.name === name) ? 'other' : name,
        source: parent, at: new Date(at).toISOString(), ms, status });
    }
  }
  const seen = new Set();
  let repeated = 0;
  for (const row of log.timeline) if (row.kind === 'agent') {
    for (const file of row.input?.files ?? []) if (file !== row.task) {
      if (seen.has(file)) repeated++;
      seen.add(file);
    }
  }
  return {
    run: log.run, devin: log.devin, devinStatus: log.devinStatus, flow: log.flow, start, end, wallMs, calls, dispatches,
    status: log.partial ? log.flow.pending?.type ?? 'running' : result, closed: !log.partial, rows,
    usage: (log.tokens.perAgent ?? []).map(({ agent, calls, input, output, cacheRead, how, attribution }) => (
      { agent, calls, input, output, cacheRead, how, attribution }
    )),
    repeated, sameFailure: log.fixCycles.filter((fix) => fix.sameFailureTwice).length,
    inventory: log.inventory, metering: log.tokens.metering ?? [],
    writes: log.agents.map(({ role, files }) => ({ agent: role, count: files.written?.length ?? null })),
    activity: events.filter((row) => row.observed).map(project),
  };
}

export function runProfile(report) {
  return profile(dashboardData(report));
}

export const sharedMetrics = (report) => runProfile(report).metrics;

export function screenMetrics(report) {
  const screenOf = (taskId) => taskId?.split(':')[0];
  const rows = timelineRows(report).filter((row) => row.taskId);
  const calls = report.usage.metering ?? [];
  return [...new Set(rows.map((row) => screenOf(row.taskId)))].map((screen) => {
    const activity = rows.filter((row) => screenOf(row.taskId) === screen);
    const usage = calls.filter((row) => screenOf(row.taskId) === screen);
    const start = Math.min(...activity.map((row) => Date.parse(row.at)));
    const wallMs = activity.every((row) => row.ms != null)
      ? Math.max(...activity.map((row) => Date.parse(row.at) + row.ms)) - start : null;
    return { screen, metrics: profile({ rows: activity, metering: usage, activity: [],
      start: new Date(start).toISOString(), wallMs, usage }).metrics };
  });
}
