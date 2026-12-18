import { appendFileSync, closeSync, constants, fchmodSync, fstatSync, lstatSync, openSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { ensurePrivateDirectories, privateFile } from '../private-store.mjs';

const label = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const taskId = /^[a-zA-Z0-9][a-zA-Z0-9._-]*:[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const timestamp = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));
const actionTypes = ['next', 'dispatch', 'analyse', 'ask', 'decide', 'end'];
const work = ['dispatch', 'analyse'];
const limit = 2 * 1024 * 1024;

export function readPrivateInput(root, path) {
  const { file } = privateFile(root, path);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw new Error('telemetry input must be a private regular file below 2 MiB');
  return readFileSync(file, 'utf8');
}
const readFile = readPrivateInput;

function callLog(root, dir) {
  return (readFile(root, `${dir}/loop-calls.jsonl`) ?? '').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

export function writeLoopCall(root, dir, row) {
  const { file, relativePath } = privateFile(root, `${dir}/loop-calls.jsonl`);
  ensurePrivateDirectories(root, relativePath);
  const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const stat = fstatSync(fd);
    const value = `${JSON.stringify(row)}\n`;
    if (!stat.isFile() || stat.nlink !== 1 || stat.size + Buffer.byteLength(value) > limit) throw new Error('loop call log must be a private regular file below 2 MiB');
    fchmodSync(fd, 0o600);
    appendFileSync(fd, value);
  } finally {
    closeSync(fd);
  }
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
  for (const name of paths) {
    const path = typeof name === 'string' && name.startsWith('.harness/') ? `private/${name}` : name;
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
      const path = typeof d.task === 'string' && d.task.startsWith('.harness/') ? `private/${d.task}` : d.task;
      const item = typeof path === 'string' ? tasks.get(path) : tasks.get(`${d.taskId}:${d.attempt}`);
      return { kind: 'agent', name: d.role, at, ms, taskId: d.taskId, attempt: d.attempt,
        status: end ? 'returned' : state.finishedAt ? 'interrupted' : 'waiting', outcome: end ? 'returned' : 'not returned', action: action.id,
        task: item?.file, fixSource: item?.fix, input: dispatchInput(root, dir, item, d.read) ?? undefined,
        what: `${d.taskId} attempt ${d.attempt}`, timeSource: 'dispatch to --done' };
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
    dispatchActions: calls.length ? calls.filter((call) => work.includes(call.action.type) && !call.repeated).length : null,
    lastCall: calls.at(-1)?.at,
    duplicateChars: tasks.size ? [...tasks].filter(([key, item]) => key.startsWith(`${dir}/`) && item)
      .reduce((total, [, item]) => total + item.duplicate, 0) : null,
  };
}
