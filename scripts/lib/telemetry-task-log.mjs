import { platform, release } from 'node:os';
import { readFileSync } from 'node:fs';

const failure = /^(fail|failed|no-go|blocked|error|interrupted)$/i;
const unavailable = '\u2014';
const dot = ' \u00b7 ';
const sources = { 'devin-local': 'devin', 'copilot-otel': 'copilot' };

function harnessVersion() {
  try {
    return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version ?? null;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

const pairing = {
  'agent-start': 'agent-end', 'gate-start': 'gate-end',
  'stage-start': 'stage-end', 'observed-start': 'observed-end',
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
          : ['decision', 'human-intervention'].includes(kind) ? ['person', event.stage]
            : ['driver', event.stage ?? kind];
    const outcome = status === 'error' || status === 'interrupted' ? 'FAIL'
      : status === 'waiting' ? 'not returned' : end?.outcome ?? status;
    return [{ kind: category, name, at, ms, status, outcome, observed: kind === 'observed-start',
      what: kind === 'correction' ? `Correction cycle ${event.cycle}: ${name}` : name }];
  });
}

function tokensFor(usage) {
  if (!usage.reportedCallCount) return { available: false, source: null, dropAt: null };
  const metrics = (row) => ({
    input: row.inputTokens, output: row.outputTokens, cacheRead: row.cacheReadTokens,
    cacheWrite: row.cacheWriteTokens, reasoning: row.reasoningTokens,
  });
  const perAgent = usage.byAgent.filter((row) => row.calls != null).map((row) => ({
    agent: row.name, calls: row.calls, ...metrics(row),
    models: row.models, how: row.how, attribution: row.attribution,
  }));
  return {
    available: true, source: usage.source, metering: usage.metering, operations: [], spans: null,
    calls: usage.reportedCallCount, perAgent, total: { calls: usage.reportedCallCount, ...metrics(usage.totals) },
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
  const end = report.endedAt ?? report.events.at(-1)?.at ?? report.startedAt;
  const wallMs = Date.parse(end) - start;
  const rows = activities(report.events, partial);
  const timeline = rows.filter((row) => !row.observed).map((row) => {
    const t = Date.parse(row.at);
    return {
      t, kind: row.kind, who: row.kind === 'agent' ? row.name : row.kind,
      ...(row.kind === 'agent' ? { whoId: row.name, role: row.name } : { step: row.name }),
      what: row.what, ms: row.ms, outcome: row.outcome,
      ...(row.kind === 'agent' ? { modelSource: null, timeSource: 'recorded activity' } : {}),
      at: row.at, offsetMs: t - start,
    };
  }).sort((a, b) => a.t - b.t || Number(a.kind === 'agent') - Number(b.kind === 'agent'));
  const agentRows = timeline.filter((row) => row.kind === 'agent');
  const agents = [...new Set(agentRows.map((row) => row.role))].map((role) => {
    const mine = agentRows.filter((row) => row.role === role);
    return {
      role, display: role, ms: mine.every((row) => row.ms != null) ? mine.reduce((sum, row) => sum + row.ms, 0) : null,
      dispatches: null, tasks: [], files: { source: 'unavailable', locks: [], written: null },
      input: { max: null, total: null, perDispatch: [] }, gates: [],
    };
  });
  return {
    schema: 1, run: report.runId, generatedAt, partial,
    flow: { tasks: [], pending: null },
    header: {
      request: null, playbook: null, result: partial ? 'open' : report.outcome,
      start: report.startedAt, end, wallMs, calls: null, callsSource: null, dispatches: null, dispatchActions: null,
      tool: sources[report.usage.source] ?? null, harness: harnessVersion(), node: process.version, os: `${platform()} ${release()}`,
    },
    inventory: { skills: [], components: null, duplicateChars: null, missing: null },
    timeline, agents, fixCycles: [], rounds: {},
    time: {
      wallMs, agentsMs: elapsed(agentRows), scriptsMs: null, personMs: null, otherMs: null, pipelineMs: null,
      longest: timeline.filter((row) => row.ms != null).sort((a, b) => b.ms - a.ms).slice(0, 5)
        .map(({ who, whoId, what, ms, offsetMs }) => ({ who: whoId ?? who, what, ms, offsetMs })),
    },
    tokens: tokensFor(report.usage), operations: [], look: [],
  };
}

export const serializeTaskLog = (log) => `${JSON.stringify(log, null, 2)}\n`;

export function eventCsv(report) {
  const rows = activities(report.events, !report.endedAt).sort((a, b) => (
    Date.parse(b.at) - Date.parse(a.at) || Number(a.observed) - Number(b.observed)
  ));
  const quote = (value) => `"${String(value ?? '').replace(/^[=+@-]/, "'$&").replaceAll('"', '""')}"`;
  return ['time,kind,name,ms,status', ...rows.map(({ at, kind, name, ms, status }) => [at, kind, name, ms, status].map(quote).join(','))].join('\r\n');
}

export function sharedMetrics(report) {
  const partial = !report.endedAt;
  const end = report.endedAt ?? report.events.at(-1)?.at ?? report.startedAt;
  const { inputTokens, outputTokens } = report.usage.totals;
  return {
    wallMs: Date.parse(end) - Date.parse(report.startedAt),
    tokens: inputTokens != null && outputTokens != null ? inputTokens + outputTokens : null,
    errors: activities(report.events, partial).filter((row) => ['error', 'interrupted'].includes(row.status)).length,
  };
}

function duration(ms) {
  if (ms == null) return unavailable;
  if (ms < 950) return `${Math.round(ms)} ms`;
  if (ms < 59500) return `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`;
}

const offset = (ms) => `+${Math.floor(Math.round(ms / 1000) / 60)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`;
const label = (value) => String(value ?? unavailable).replaceAll('|', '\\|').replaceAll('\n', ' ');
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((row) => `| ${row.map(label).join(' | ')} |`);
const share = (n, d) => n == null || !d ? unavailable : `${Math.round(100 * n / d)}%`;

export function renderTaskLog(log, jsonPath) {
  const h = log.header;
  const t = log.time;
  const token = log.tokens;
  const shown = log.timeline.slice(0, 60);
  const lines = [
    `# Task log of run ${log.run}`, '',
    `Derived by script from the run folder${log.partial ? '; the run is still open, so this log is partial' : ''}. The same data, whole: \`${jsonPath}\`.`, '',
    `- Request: \`${h.request ?? '?'}\``,
    `- Result: ${h.result ?? unavailable}${dot}playbook ${h.playbook ?? '?'}`,
    `- Start ${h.start}${dot}end ${h.end}${log.partial ? ' (last recorded step)' : ''}${dot}wall clock ${duration(h.wallMs)}`,
    `- Loop calls: ${label(h.calls)} (${label(h.callsSource)})${dot}dispatches: ${label(h.dispatches)} in ${label(h.dispatchActions)} action(s)`,
    `- Tool: ${label(h.tool)}${dot}harness ${label(h.harness)}${dot}Node ${h.node}${dot}${h.os}`, '',
    '## Timeline', '',
    ...table(['At', 'Who', 'What', `Tier${dot}model`, 'Took', 'Outcome'], shown.map((row) => [
      offset(row.offsetMs), row.kind === 'agent' ? `${row.who} (${row.whoId})` : row.who, row.what,
      row.kind === 'agent' ? `${row.tier ?? '?'}${dot}${row.model ?? "the agent's own"}` : null, duration(row.ms), row.outcome,
    ])),
    ...(log.timeline.length > shown.length ? ['', `${log.timeline.length - shown.length} more row(s) in the JSON.`] : []), '',
    `A script step's time is the gap since the previous logged step of the same call.${log.timeline.some((row) => row.kind === 'agent') ? ' Agent times use recorded activity windows.' : ''}`, '',
    '## Agents', '',
    ...(!log.agents.length ? ['No agent was dispatched.', ''] : log.agents.flatMap((agent) => [
      `### ${agent.display} (${agent.role})`,
      `- Tasks: ${agent.tasks.length ? agent.tasks.map((task) => task.taskId).join('; ') : unavailable}`,
      `- Time: ${duration(agent.ms)} in ${label(agent.dispatches)} dispatch(es)`,
      `- Input handed by the harness: ${label(agent.input.max)} characters at most per dispatch, ${label(agent.input.total)} in total`,
      `- Files written: ${label(agent.files.written?.length)}. Source: ${agent.files.source}.`,
      '- Gates on its tasks: none recorded on its tasks', '',
    ])),
    '## Fix cycles', '', 'None.', '', '## Fix rounds on the visual comparison', '', 'None.', '',
    '## Where the time went', '',
    `- Agents (dispatch to --done, parallel ones counted once): ${duration(t.agentsMs)} (${share(t.agentsMs, t.wallMs)})`,
    `- Scripts: ${duration(t.scriptsMs)} (${share(t.scriptsMs, t.wallMs)}), of which the pipeline: ${duration(t.pipelineMs)}`,
    `- Waiting for a person: ${duration(t.personMs)}${dot}the lead between calls and anything not logged: ${duration(t.otherMs)}`,
    '- The five longest steps:',
    ...t.longest.map((row, i) => `  ${i + 1}. ${duration(row.ms)}${dot}${row.who}${dot}${row.what} (at ${offset(row.offsetMs)})`),
    '', '## Tokens', '',
  ];
  if (token.available) {
    const { total } = token;
    const cells = (r) => [r.calls, r.input, r.output, r.cacheRead, r.cacheWrite];
    const description = token.source === 'normalized-assistant-usage'
      ? `Normalized assistant usage${dot}${token.calls} recorded model calls.`
      : h.tool === 'devin' ? `Devin${dot}${token.calls} recorded model calls in ${token.source}.`
        : `From Copilot's OpenTelemetry spans (\`${token.source}\`): ${token.calls} model call(s) inside this run's time. Credits are not in that file; they show only in the chat.`;
    lines.push(description, '',
      ...table(['Agent', 'Model calls', 'Input', 'Output', 'Cache read', 'Cache write', 'Models', 'Attributed by'], [
        ...token.perAgent.map((r) => [r.agent, ...cells(r), r.models.join(', '), r.how.join(', ')]),
        ['Total', ...cells(total), null, null],
      ]), '');
    if (total.input != null && total.output != null && total.input + total.output > 0) lines.push(`Total tokens${dot}${total.input + total.output}`, '');
  } else {
    lines.push(h.tool === 'devin' ? 'No Devin token records for this run. Session counters do not report tokens.' : 'No token records for this run.', '');
  }
  return [...lines, '## What to look at', '', ...(log.look.length ? log.look.map((note) => `- ${note}`) : ['Nothing matched the rules.']), ''].join('\n');
}
