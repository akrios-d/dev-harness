import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, constants, fchmodSync, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ensurePrivateDirectories, privateFile } from './private-store.mjs';

const SINK = /^private\/\.harness\/run\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}\/activity\.jsonl$/;
const LABEL = /^[a-zA-Z0-9][a-zA-Z0-9. _-]{0,79}$/;
const STATES = ['ok', 'error', 'interrupted', 'skipped'];
const LIMIT = 2 * 1024 * 1024;

export const activityPath = (runFile) => runFile.replace(/state\.json$/, 'activity.jsonl');

export function observeActivity(group, name, { root = process.cwd(), sink = process.env.HARNESS_ACTIVITY } = {}) {
  if (!sink) return () => {};
  const id = randomUUID();
  const start = performance.now();
  const warn = (error) => console.error(`execution-activity: ${error.message}`);
  function write(event, extra = {}) {
    const { file, relativePath, root: base } = privateFile(root, sink);
    if (!SINK.test(relativePath) || !LABEL.test(group) || !LABEL.test(name)) throw new Error('invalid activity sink or label');
    const runFile = relativePath.replace(/activity\.jsonl$/, 'state.json');
    if (!lstatSync(privateFile(base, runFile).file).isFile()) throw new Error('activity sink requires an existing telemetry run');
    ensurePrivateDirectories(base, relativePath);
    const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size >= LIMIT) throw new Error('activity sink must be a private regular file below 2 MiB');
      fchmodSync(fd, 0o600);
      appendFileSync(fd, `${JSON.stringify({ time: new Date().toISOString(), event, id, group, name, ...extra })}\n`);
    } finally {
      closeSync(fd);
    }
  }
  try { write('start'); } catch (error) { warn(error); return () => {}; }
  let ended = false;
  return (status = 'ok') => {
    if (ended) return;
    ended = true;
    try {
      if (!STATES.includes(status)) throw new Error('invalid activity status');
      write('end', { status, ms: Math.round(performance.now() - start) });
    } catch (error) { warn(error); }
  };
}

export function readActivity(root, runFile, { createdAt, finishedAt }) {
  const path = activityPath(runFile);
  const info = lstatSync(resolve(root, path), { throwIfNoEntry: false });
  if (!info) return [];
  const { file } = privateFile(root, path);
  if (!info.isFile() || info.nlink !== 1 || info.size > LIMIT + 1024) throw new Error('invalid activity sink file');
  const starts = new Map();
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line, index) => {
    const row = JSON.parse(line);
    const fail = () => { throw new Error(`invalid activity row ${index + 1}`); };
    const time = Date.parse(row?.time);
    if (!Number.isFinite(time) || typeof row.id !== 'string' || !/^[0-9a-f-]{36}$/.test(row.id)
      || typeof row.group !== 'string' || typeof row.name !== 'string'
      || !LABEL.test(row.group) || !LABEL.test(row.name)) fail();
    const at = new Date(time).toISOString();
    if (at < createdAt || (finishedAt && at > finishedAt)) return [];
    if (row.event === 'start' && !starts.has(row.id)) starts.set(row.id, row);
    else if (row.event === 'end' && STATES.includes(row.status) && Number.isSafeInteger(row.ms) && row.ms >= 0) {
      const start = starts.get(row.id);
      if (!start || start.group !== row.group || start.name !== row.name) fail();
      starts.delete(row.id);
    } else fail();
    return [{ id: `observed-${index + 1}`, observationId: row.id, at, kind: `observed-${row.event}`, actor: row.group, activity: row.name,
      stage: null, gate: null, agent: null, outcome: null, status: row.event === 'end' ? row.status : null, cycle: null,
      durationMs: row.event === 'end' ? row.ms : null, note: null }];
  });
}
