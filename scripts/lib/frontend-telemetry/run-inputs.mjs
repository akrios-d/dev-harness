import { lstatSync, readdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { appendPrivateLines, privateFile, readPrivateInput as readFile } from '../private-store.mjs';
import { readAgentEvents, hookInterval } from './agent-events.mjs';
import { devinCost } from './devin-sampling.mjs';

const label = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const taskId = /^[a-zA-Z0-9][a-zA-Z0-9._-]*:[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const timestamp = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));
const actionTypes = ['next', 'dispatch', 'analyse', 'ask', 'decide', 'end'];
const work = ['dispatch', 'analyse'];

export function callLog(root, dir) {
  return (readFile(root, `${dir}/loop-calls.jsonl`) ?? '').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

export function writeLoopCall(root, dir, row) {
  appendPrivateLines(root, `${dir}/loop-calls.jsonl`, [row]);
}

function fixSource(text) {
  const head = text.split('\n', 2)[1] ?? '';
  if (/fix requested by a person/.test(head)) return 'request';
  return /\bfix \(attempt \d+\)/.test(head) ? 'gate' : null;
}

function taskFiles(root, dir) {
  const prefix = `${dir}/tasks`;
  const folder = privateFile(root, `${prefix}/.check`).file;
  const path = dirname(folder);
  if (!lstatSync(path, { throwIfNoEntry: false })) return new Map();
  const tasks = new Map();
  const seen = new Set();
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const match = /^([a-zA-Z0-9][\w.-]*)\.([a-zA-Z0-9][\w-]*)\.(\d+)(?:-record\d+)?(?:-dispatch\d+)?\.md$/.exec(entry.name);
    if (!match) continue;
    const [, screen, step, attempt] = match;
    const file = `${prefix}/${entry.name}`;
    const text = readFile(root, file);
    if (text == null) continue;
    const key = `${screen}:${step}:${Number(attempt)}`;
    const hash = createHash('sha256').update(text).digest('hex');
    const duplicate = seen.has(hash) ? text.length : 0;
    seen.add(hash);
    const namedBrief = /^read (\S+)/.exec(text)?.[1];
    const brief = namedBrief && /^briefs\/[a-zA-Z0-9._-]+\.md$/.test(namedBrief)
      ? readFile(root, `${dir}/briefs/${basename(namedBrief)}`) : null;
    const item = { file, chars: text.length, brief: brief?.length ?? null, duplicate, fix: fixSource(text) };
    // Multiple archived attempts without an explicit file reference are ambiguous.
    if (tasks.has(key)) tasks.set(key, null);
    else tasks.set(key, item);
    tasks.set(file, item);
  }
  return tasks;
}

function dispatchInput(root, dir, item, paths) {
  if (!item || !Array.isArray(paths)) return null;
  const packets = [];
  for (const path of paths) {
    if (typeof path !== 'string' || !path.startsWith(`${dir}/`) || !/^(?:packets|context)\/[a-zA-Z0-9._-]+\.md$/.test(path.slice(dir.length + 1))) return null;
    const text = readFile(root, path);
    if (text == null) return null;
    packets.push(text.length);
  }
  const brief = item.brief;
  if (brief == null) return null;
  const packet = packets.reduce((total, n) => total + n, 0);
  return { brief, packet, task: item.chars, total: brief + packet + item.chars };
}

export function loadRunInputs(root, dir, state) {
  const tasks = taskFiles(root, dir);
  const hooks = readAgentEvents(root, dir);
  const calls = callLog(root, dir).filter((c) => timestamp(c?.startedAt) && timestamp(c.at) &&
    c.startedAt >= state.createdAt && c.at >= c.startedAt && (!state.finishedAt || c.at <= state.finishedAt) &&
    actionTypes.includes(c.action?.type)).sort((a, b) => a.at.localeCompare(b.at));
  const windows = calls.filter(({ action, repeated }) => !!action.id && !repeated && label.test(action.id) &&
    [...work, 'ask', 'decide'].includes(action.type)).flatMap((call) => {
    const { action, at } = call;
    const end = calls.find((next) => next !== call && next.at >= at && next.done === action.id && !next.refused)?.at;
    const ms = end ? Date.parse(end) - Date.parse(at) : null;
    if (!work.includes(action.type)) {
      const step = label.test(action.step ?? '') ? action.step : action.type;
      return [{ kind: 'person', name: step, at, ms, status: end ? 'ok' : state.finishedAt ? 'interrupted' : 'waiting', outcome: end ? 'answered' : 'waiting',
        what: `${action.type} (${step}) ${action.id}`, action: action.id, decision: action.type }];
    }
    return (Array.isArray(call.dispatches) ? call.dispatches : []).filter((d) => taskId.test(d.taskId ?? '') &&
      label.test(d.role ?? '') && count(d.attempt) && d.attempt > 0).map((d) => {
      const path = d.task;
      const item = typeof path === 'string' ? tasks.get(path) : tasks.get(`${d.taskId}:${d.attempt}`);
      const interval = hookInterval(hooks, d.role, at, end);
      return { kind: 'agent', name: d.role, at: interval?.at ?? at, ms: interval?.ms ?? ms, taskId: d.taskId, attempt: d.attempt,
        status: end ? 'returned' : state.finishedAt ? 'interrupted' : 'waiting', outcome: end ? 'returned' : 'not returned', action: action.id,
        task: item?.file, fixSource: item?.fix, input: dispatchInput(root, dir, item, d.read) ?? undefined,
        what: `${d.taskId} attempt ${d.attempt}`, timeSource: interval ? 'subagent hooks' : 'dispatch to --done' };
    });
  });
  const roundFields = ['n', 'before', 'after'];
  const rounds = Object.fromEntries(Object.entries(state.driver?.rounds ?? {}).flatMap(([id, list]) => {
    if (!label.test(id) || !Array.isArray(list)) return [];
    return [[id, list.flatMap((round) => {
      if (round?.reopened === true) return [{ reopened: true }];
      if (!count(round?.n) || !count(round.before) || (round.after != null && !count(round.after))) return [];
      const items = (values) => Array.isArray(values) ? values.map((_, i) => `item-${i + 1}`) : [];
      return [{ ...Object.fromEntries(roundFields.map((key) => [key, round[key] ?? null])),
        handed: (Array.isArray(round.handed) ? round.handed : []).map((entry, i) => ({
          subject: `item-${i + 1}`, owner: typeof entry?.owner === 'string' && label.test(entry.owner) ? entry.owner : 'unknown',
        })), held: items(round.held), fixed: items(round.fixed), added: items(round.added), strong: items(round.strong) }];
    })]];
  }));
  return {
    tasks, windows, rounds, callCount: calls.length || null,
    devin: devinCost(calls), devinStatus: calls.findLast((call) => call.devinStatus)?.devinStatus,
    devinRequests: calls.flatMap((call) => Array.isArray(call.devinRequests) ? call.devinRequests : []),
    dispatchActions: calls.length ? calls.filter((call) => work.includes(call.action.type) && !call.repeated).length : null,
    lastCall: calls.at(-1)?.at,
    duplicateChars: tasks.size ? [...tasks].filter(([key, item]) => key.startsWith(`${dir}/`) && item)
      .reduce((total, [, item]) => total + item.duplicate, 0) : null,
  };
}
