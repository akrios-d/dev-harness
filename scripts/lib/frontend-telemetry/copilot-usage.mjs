// Token usage of GitHub Copilot in VS Code, from the one thing it writes that a script can read: its OpenTelemetry
// spans. Two files carry them: the JSON-lines file of the file exporter (github.copilot.chat.otel.outfile, one span per
// line) and the OTLP JSON a person exports from the Agent Debug Logs panel (resourceSpans). Each `chat` span is one model
// call with gen_ai.usage.* token counts and the model; `invoke_agent` spans say which agent made it. Credits are not in
// either file. Nothing here reads another tool's transcript, and nothing is estimated.
import { existsSync, readFileSync } from 'node:fs';

const num = (v) => { const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : null; };
const anyValue = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v.intValue ?? v.doubleValue ?? v.stringValue ?? v.boolValue ?? null : v);
const attrsOf = (a) => (Array.isArray(a) ? Object.fromEntries(a.map((x) => [x.key, anyValue(x.value)])) : a && typeof a === 'object' ? a : {});

/** A span time in ms since the epoch: unix nanos (string or number), an [seconds, nanos] pair, an ISO string, or ms. */
export function spanTime(v) {
  if (v == null) return null;
  if (Array.isArray(v)) return num(v[0]) == null ? null : num(v[0]) * 1000 + (num(v[1]) ?? 0) / 1e6;
  if (typeof v === 'string' && !/^\d+$/.test(v.trim())) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return n > 1e17 ? n / 1e6 : n > 1e14 ? n / 1e3 : n > 1e11 ? n : n * 1000;
}

/** One span in the shape the log uses, from either source shape; null when the object is not a span. */
export function normalizeSpan(o) {
  if (!o || typeof o !== 'object' || typeof o.name !== 'string') return null;
  const a = attrsOf(o.attributes);
  const ctx = typeof o.spanContext === 'function' ? null : o.spanContext ?? o.context ?? null;
  const start = spanTime(o.startTimeUnixNano ?? o.startTime ?? o.start);
  if (start == null) return null;
  const end = spanTime(o.endTimeUnixNano ?? o.endTime ?? o.end) ?? start;
  const op = a['gen_ai.operation.name'] ?? o.name.split(' ')[0];
  return {
    trace: ctx?.traceId ?? o.traceId ?? null, run: a['harness.run.id'] ?? o.runId ?? null,
    id: ctx?.spanId ?? o.spanId ?? o.id ?? null, parent: o.parentSpanId ?? o.parentSpanContext?.spanId ?? o.parentId ?? null,
    name: o.name, op, start, end,
    agent: a['gen_ai.agent.name'] ?? null, conversation: a['gen_ai.conversation.id'] ?? null,
    model: a['gen_ai.response.model'] ?? a['gen_ai.request.model'] ?? null,
    input: num(a['gen_ai.usage.input_tokens']), output: num(a['gen_ai.usage.output_tokens']),
    cacheRead: num(a['gen_ai.usage.cache_read.input_tokens']), cacheWrite: num(a['gen_ai.usage.cache_creation.input_tokens']),
    fixed: num(a['harness.context.fixed_tokens']),
    usd: num(a['harness.cost.usd']), context: num(a['harness.context.tokens']), limit: num(a['harness.context.limit']),
    tool: a['gen_ai.tool.name'], skill: a['harness.skill.name'], failed: o.status?.code === 2 || o.status?.code === 'ERROR',
    reasoning: num(a['gen_ai.usage.reasoning.output_tokens'] ?? a['gen_ai.usage.reasoning_tokens']),
  };
}

function spansIn(o, out) {
  if (Array.isArray(o)) { for (const x of o) spansIn(x, out); return; }
  if (!o || typeof o !== 'object') return;
  if (Array.isArray(o.resourceSpans)) {
    for (const rs of o.resourceSpans) for (const ss of rs.scopeSpans ?? rs.instrumentationLibrarySpans ?? []) for (const sp of ss.spans ?? []) spansIn(sp, out);
    return;
  }
  const s = normalizeSpan(o);
  if (s) out.push(s);
}

/** The spans of a usage file: one JSON document (OTLP export) or JSON lines (file exporter). Unreadable lines are skipped. */
export function parseUsage(text) {
  const out = [];
  try { spansIn(JSON.parse(text), out); return out; } catch { /* not one document: JSON lines */ }
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { spansIn(JSON.parse(line), out); } catch { /* a cut or foreign line */ }
  }
  return out;
}

export const readUsage = (file) => (existsSync(file) ? parseUsage(readFileSync(file, 'utf8')) : []);

const ZERO = () => ({ calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, models: [], how: [] });
const add = (t, s, how) => {
  t.calls += 1;
  for (const k of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning']) t[k] += s[k] ?? 0;
  if (s.model && !t.models.includes(s.model)) t.models.push(s.model);
  if (!t.how.includes(how)) t.how.push(how);
};

/**
 * Sums the model calls of a run per harness agent.
 *   spans: normalized spans · from/to: the run window in ms · roleOf(name): the harness role behind an agent name, or null
 *   intervals: [{ role, start, end }] from the subagent hooks · windows: [{ id, start, end, roles }] one per dispatch
 * Who made a call, in this order: the agent name on the nearest `invoke_agent` span above it; the one hook interval that
 * holds it; the dispatch window that holds it, when one role ran there (several roles: a shared row, never split). A call
 * under the top `invoke_agent` span, or outside every window, is the lead's.
 */
// A tagged conversation must never bleed into a different run. With no tag, retain time-based attribution.
export function spansForRun(spans, run, from, to) {
  const traces = new Map();
  for (const s of spans) if (s.trace && s.run) {
    if (!traces.has(s.trace)) traces.set(s.trace, new Set());
    traces.get(s.trace).add(s.run);
  }
  return spans.filter(s => {
    if (s.start < from || s.start > to) return false;
    if (!run) return true;
    if (s.run) return s.run === run;
    const tagged = traces.get(s.trace);
    return !tagged || (tagged.size === 1 && tagged.has(run));
  });
}
export function attributeUsage({ spans, from, to, run, roleOf = () => null, intervals = [], windows = [] }) {
  const inRun = uniqueRunSpans(spans, run, from, to);
  return attributeRunUsage(inRun, roleOf, intervals, windows);
}

export function uniqueRunSpans(spans, run, from, to) {
  // An exporter may retry the same span. A missing id is never a reason to discard a call.
  const seen = new Set();
  return spansForRun(spans, run, from, to).filter(s => {
    if (!s.id) return true;
    const key = JSON.stringify([s.trace, s.id, s.start]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function attributeRunUsage(inRun, roleOf, intervals, windows) {
  const spanKey = (s, id) => JSON.stringify([s.trace, id]);
  const byId = new Map(inRun.filter(s => s.id).map(s => [spanKey(s, s.id), s]));
  const calls = inRun.filter((s) => s.op === 'chat' && (s.input != null || s.output != null));
  const agentAbove = (s) => { for (let p = byId.get(spanKey(s, s.parent)), n = 0; p && n < 64; p = byId.get(spanKey(p, p.parent)), n++) if (p.op === 'invoke_agent') return p; return null; };
  const rows = new Map();
  const row = (key) => { if (!rows.has(key)) rows.set(key, ZERO()); return rows.get(key); };
  const metering = [];
  function record(agent, c, how) {
    add(row(agent), c, how);
    const candidates = windows.flatMap(w => w.start <= c.start && c.start < w.end ?
      (w.attempts ?? []).filter(a => a.role === agent && (!c.task || a.task === c.task)).map(a => ({ attempt:a.attempt, action:w.id, taskId:a.taskId })) : []);
    const valid = n => Number.isFinite(n) && n >= 0 ? n : null;
    const match = candidates.length === 1 ? candidates[0] : null;
    metering.push({ agent, at: c.start, attempt: match?.attempt ?? null, action: match?.action, ...(match?.taskId ? {taskId:match.taskId} : {}),
      invocation: indices.get(agentAbove(c)), how, cacheRead:valid(c.cacheRead),
      model:typeof c.model==='string' && /^[a-zA-Z0-9._:/-]{1,90}$/.test(c.model) ? c.model : null,
      reason:c.reason, tools:c.tools,
      input: valid(c.input), output: valid(c.output), context: valid(c.context), fixed: valid(c.fixed), limit: valid(c.limit), usd: valid(c.usd) });
  }
  const operations = [];
  const observed = inRun.filter(s => ['execute_tool','invoke_agent','harness.wait','harness.skill'].includes(s.op));
  const indices = new Map(observed.map((span,i) => [span,i]));
  for (const span of observed) {
    const parent = agentAbove(span);
    const tool = String(span.tool ?? '').toLowerCase();
    const kind = { execute_tool: 'tool', invoke_agent: 'invocation', 'harness.wait': 'dependency', 'harness.skill': 'skill' }[span.op];
    let container = byId.get(spanKey(span, span.parent));
    for (let n = 0; container && !indices.has(container) && n < 64; n++)
      container = byId.get(spanKey(container, container.parent));
    operations.push({ kind, containerIndex: indices.get(container) ?? null, index: indices.get(span), parentIndex: indices.get(parent) ?? null,
      name: kind === 'dependency' ? 'dependency' : kind === 'skill' ? (/^[a-z0-9-]{1,60}$/.test(span.skill ?? '') ? span.skill : 'unknown') :
        span.op === 'invoke_agent' ? roleOf(span.agent) || 'unknown' :
        ['read','write','edit','search','shell','test','read_file','write_file','apply_patch','run_in_terminal'].includes(tool) ? tool : 'other',
      parent: parent ? roleOf(parent.agent) || 'unknown' : 'root', at: span.start, ms: Math.max(0, span.end - span.start),
      status: span.failed ? 'error' : 'ok' });
  }
  for (const c of calls) {
    const executor = c.task && windows.flatMap(w => w.start <= c.start && c.start < w.end
      ? (w.attempts ?? []).filter(a=>a.task === c.task) : []);
    if (executor?.length === 1) { record(executor[0].role, c, 'Devin task path'); continue; }
    const a = agentAbove(c);
    const named = a ? roleOf(a.agent) : null;
    if (named) { record(named, c, 'agent name on the span'); continue; }
    if (a && !agentAbove(a)) { record('lead', c, 'top agent span'); continue; }
    const hooked = [...new Set(intervals.filter((i) => c.start >= i.start && c.start <= i.end).map((i) => i.role))];
    if (hooked.length === 1) { record(hooked[0], c, 'subagent hook interval'); continue; }
    const w = windows.find((x) => c.start >= x.start && c.start <= x.end);
    if (!w) { record('lead', c, 'outside every dispatch'); continue; }
    if (w.roles.length === 1) record(w.roles[0], c, 'dispatch window');
    else record(`${w.roles.join(' + ')} (dispatch ${w.id}, not separable)`, c, 'dispatch window');
  }
  metering.sort((a,b) => a.at - b.at);
  const perAgent = [...rows].map(([agent, t]) => ({ agent, ...t,
    attribution: t.how.every(h => h === 'agent name on the span' || h === 'Devin task path') ? 'named' : 'inferred' }));
  const total = perAgent.reduce((t, r) => { for (const k of ['calls', 'input', 'output', 'cacheRead', 'cacheWrite', 'reasoning']) t[k] += r[k]; return t; }, ZERO());
  return { metering, operations, spans: inRun.length, calls: calls.length, perAgent, total: { calls: total.calls, input: total.input, output: total.output, cacheRead: total.cacheRead, cacheWrite: total.cacheWrite, reasoning: total.reasoning } };
}
