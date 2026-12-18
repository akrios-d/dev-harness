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
const packetSections = [
  ['catalog', 'Design System'], ['story', 'Story'], ['gates', '`spec` gate'],
  ['measurements', 'Measured PNG'], ['kit', 'Kit:'], ['settings', 'Project modes'],
];

export function isPacketPath(dir, path) {
  return typeof path === 'string' && path.startsWith(`${dir}/`) &&
    /^(?:packets|context)\/[a-zA-Z0-9._-]+\.md$/.test(path.slice(dir.length + 1));
}

export const inputFingerprint = (text) => text?.length
  ? { sha256: createHash('sha256').update(text).digest('hex'), chars: text.length } : null;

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
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const match = /^([a-zA-Z0-9][\w.-]*)\.([a-zA-Z0-9][\w-]*)\.(\d+)(?:-record\d+)?(?:-dispatch\d+)?\.md$/.exec(entry.name);
    if (!match) continue;
    const [, screen, step, attempt] = match;
    const file = `${prefix}/${entry.name}`;
    const text = readFile(root, file);
    if (text == null) continue;
    const key = `${screen}:${step}:${Number(attempt)}`;
    const namedBrief = /^read (\S+)/.exec(text)?.[1];
    const briefName = namedBrief?.startsWith(`${dir}/`) ? namedBrief.slice(dir.length + 1) : namedBrief;
    const briefPath = /^briefs\/[a-zA-Z0-9._-]+\.md$/.test(briefName ?? '') ? `${dir}/briefs/${basename(briefName)}` : null;
    const brief = briefPath ? readFile(root, briefPath) : null;
    const item = { file, chars: text.length, brief: brief?.length ?? null, briefPath,
      briefFingerprint: inputFingerprint(brief), fix: fixSource(text) };
    // Multiple archived attempts without an explicit file reference are ambiguous.
    if (tasks.has(key)) tasks.set(key, null);
    else tasks.set(key, item);
    tasks.set(file, item);
  }
  return tasks;
}

export function dispatchInput(root, dir, item, paths, fingerprints = []) {
  if (!item || !Array.isArray(paths)) return null;
  const packets = [];
  const packetBytes = {};
  for (const path of paths) {
    if (!isPacketPath(dir, path)) return null;
    const text = readFile(root, path);
    if (text == null) return null;
    packets.push(text.length);
    const fingerprint = inputFingerprint(text);
    if (fingerprint) fingerprints.push(fingerprint);
    for (const part of text.split(/(?=^## )/m)) {
      const key = packetSections.find(([, prefix]) => part.startsWith(`## ${prefix}`))?.[0] ?? 'other';
      packetBytes[key] = (packetBytes[key] ?? 0) + Buffer.byteLength(part);
    }
  }
  const brief = item.brief;
  if (brief == null) return null;
  if (item.briefFingerprint) fingerprints.push(item.briefFingerprint);
  const packet = packets.reduce((total, n) => total + n, 0);
  return { brief, packet, packetBytes, task: item.chars, total: brief + packet + item.chars,
    files: [item.briefPath, ...paths, item.file], cited: null };
}

export function loadRunInputs(root, dir, state, probeDevin) {
  const tasks = taskFiles(root, dir);
  const hooks = readAgentEvents(root, dir);
  const calls = callLog(root, dir).filter((c) => timestamp(c?.startedAt) && timestamp(c.at) &&
    c.startedAt >= state.createdAt && c.at >= c.startedAt && (!state.finishedAt || c.at <= state.finishedAt) &&
    actionTypes.includes(c.action?.type)).sort((a, b) => a.at.localeCompare(b.at));
  const lastSeen = state.finishedAt ?? [state.createdAt, calls.at(-1)?.at, ...(state.driver?.log ?? []).map(({ at }) => at)]
    .filter(Boolean).sort().at(-1);
  const seen = new Set();
  let duplicateChars = 0;
  const windows = calls.filter(({ action, repeated }) => !!action.id && !repeated && label.test(action.id) &&
    [...work, 'ask', 'decide'].includes(action.type)).flatMap((call) => {
    const { action, at } = call;
    const end = calls.find((next) => next !== call && next.at >= at && next.done === action.id && !next.refused)?.at;
    const ms = Date.parse(end ?? lastSeen) - Date.parse(at);
    if (!work.includes(action.type)) {
      const step = label.test(action.step ?? '') ? action.step : action.type;
      return [{ kind: 'person', name: step, at, ms, status: end ? 'ok' : state.finishedAt ? 'interrupted' : 'waiting', outcome: end ? 'answered' : 'waiting',
        what: `${action.type} (${step}) ${action.id}`, action: action.id, decision: action.type }];
    }
    return (Array.isArray(call.dispatches) ? call.dispatches : []).filter((d) => taskId.test(d.taskId ?? '') &&
      label.test(d.role ?? '') && count(d.attempt) && d.attempt > 0).map((d) => {
      const path = d.task;
      const item = typeof path === 'string' ? tasks.get(path) : tasks.get(`${d.taskId}:${d.attempt}`);
      const fingerprints = d.fingerprints ?? [];
      const input = d.input ?? dispatchInput(root, dir, item, d.read, fingerprints);
      for (const { sha256, chars } of fingerprints) {
        if (seen.has(sha256)) duplicateChars += chars;
        seen.add(sha256);
      }
      const interval = hookInterval(hooks, d.role, at, end);
      const check = state.driver?.log?.findLast((entry) => entry.action === action.id && entry.gate &&
        entry.at >= at && entry.at <= (end ?? lastSeen));
      const error = check && /^(fail|failed|no-go|blocked|error|interrupted)$/i.test(check.status ?? '');
      return { kind: 'agent', name: d.role, at: interval?.at ?? at, ms: interval?.ms ?? ms, taskId: d.taskId, attempt: d.attempt,
        status: error ? 'error' : end ? 'returned' : state.finishedAt ? 'interrupted' : 'waiting',
        outcome: !end ? 'not returned' : check ? `gate ${check.gate} ${check.status}` : 'returned', action: action.id,
        task: item?.file, fixSource: item?.fix, input: input ?? undefined,
        tier: d.tier ?? null, model: d.model ?? null, escalated: d.escalated === true,
        modelSource: d.read === null ? 'derived from the agent tier' : 'named by the driver',
        ...(check ? { checkId: check.id, checkAt: Date.parse(check.at), exit: check.exit,
          diagnostic: error ? { exit: check.exit, stage: check.gate, issues: ['Recorded gate failure'] } : undefined } : {}),
        what: `${d.taskId} attempt ${d.attempt}${item?.fix ? ' (fix)' : ''}`, timeSource: interval ? 'subagent hooks' : 'dispatch to --done',
        dispatchMs: ms, dispatchAt: at, completed: !!end };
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
  for (const call of calls) for (const { id, ...round } of call.visualRounds ?? []) {
    if (['__proto__', 'constructor', 'prototype'].includes(id)) continue;
    const list = rounds[id] ?? [];
    rounds[id] = [...list, { n: list.length + 1, ...round }];
  }
  const pinned = calls.findLast((call) => call.devinAfter?.length)?.devinAfter;
  const probe = !state.finishedAt ? probeDevin?.(root, pinned, Date.parse(state.createdAt)) : null;
  const devin = devinCost(calls);
  const requests = calls.flatMap((call) => Array.isArray(call.devinRequests) ? call.devinRequests : []);
  if (probe) {
    if (devin) Object.assign(devin, devinCost([...calls, { devinAfter: probe.samples }]));
    requests.push(...(probe.requests ?? []));
  }
  return {
    tasks, windows, rounds, callCount: calls.length || null,
    devin, devinStatus: probe?.status ?? calls.findLast((call) => call.devinStatus)?.devinStatus,
    devinConnected: !!probe?.samples?.length, devinRequests: requests,
    dispatchActions: calls.length ? calls.filter((call) => work.includes(call.action.type) && !call.repeated).length : null,
    lastCall: calls.at(-1)?.at,
    pending: calls.findLast(({ action, repeated }) => action?.id && !repeated &&
      !calls.some(({ done, refused }) => done === action.id && !refused))?.action,
    duplicateChars: calls.length ? duplicateChars : null,
  };
}
