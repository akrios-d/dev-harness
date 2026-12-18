// Project-scoped Devin discovery and session counter deltas.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const keyFor = (id) => createHash('sha256').update(id).digest('hex');
const counter = (value) => Number.isFinite(value) && value >= 0 ? value : null;
export const selectedSessions = () => [...new Set((process.env.HARNESS_DEVIN_SESSIONS ?? process.env.HARNESS_DEVIN_SESSION ?? '')
  .split(',').map((s) => s.trim()).filter(Boolean))];

function databaseFile() {
  if (process.env.HARNESS_DEVIN_DB) return process.env.HARNESS_DEVIN_DB;
  const roots = [process.env.APPDATA, process.env.LOCALAPPDATA, process.env.XDG_DATA_HOME,
    join(homedir(), '.local', 'share'), join(homedir(), 'Library', 'Application Support'), join(homedir(), '.config')];
  return [process.env.CHISEL_SESSION_DB, ...roots.filter(Boolean).map((base) => join(base, 'devin', 'cli', 'sessions.db'))]
    .find((file) => file && existsSync(file));
}

function lockOwner(file, id) {
  if (!/^[\w-]+$/.test(id)) return null;
  try {
    const pid = Number(readFileSync(join(dirname(file), 'session_locks', `${id}.lock`), 'utf8').trim());
    if (!Number.isSafeInteger(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch (error) {
    if (['ENOENT', 'ESRCH', 'EPERM'].includes(error.code)) return null;
    throw error;
  }
}

export function detectDevin(root, pinned, file = databaseFile()) {
  if (!file || !existsSync(file)) return { status: 'noDatabase' };
  const Database = process.getBuiltinModule?.('node:sqlite')?.DatabaseSync;
  if (!Database) return { status: 'noSQLite' };
  const db = new Database(file, { readOnly: true });
  try {
    const explicit = selectedSessions();
    let ids;
    if (explicit.length) {
      const match = db.prepare('SELECT 1 FROM sessions WHERE id = ?');
      if (!explicit.every((id) => match.get(id))) return { status: 'missingSession' };
      ids = explicit;
    } else {
      const dirs = [...new Set([resolve(root), realpathSync.native(root)])];
      const rows = db.prepare(`SELECT id, last_activity_at FROM sessions WHERE working_directory IN (${dirs.map(() => '?').join(',')})`).all(...dirs);
      if (pinned?.length) {
        ids = pinned.map(({ key }) => rows.find(({ id }) => keyFor(id) === key)?.id);
        if (ids.some((id) => !id)) return { status: 'missingSession' };
      } else {
        const active = rows.map((row) => ({ ...row, pid: lockOwner(file, row.id) })).filter(({ pid }) => pid);
        const owners = active.filter(({ pid }) => pid === process.ppid);
        const candidates = owners.length ? owners : active.length ? active : rows.filter(({ last_activity_at }) => {
          const time = Number(last_activity_at);
          const age = Date.now() - (time < 1e12 ? time * 1000 : time);
          return age >= -5000 && age <= 300000;
        });
        if (candidates.length !== 1) return { status: candidates.length ? 'ambiguous' : 'noSession' };
        ids = [candidates[0].id];
      }
    }
    const metadata = db.prepare('SELECT metadata FROM sessions WHERE id = ?');
    const hasRequests = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'message_nodes'").get();
    const lastRow = hasRequests && db.prepare('SELECT max(row_id) AS n FROM message_nodes WHERE session_id = ?');
    const samples = ids.map((id) => {
      const value = JSON.parse(metadata.get(id)?.metadata ?? '{}');
      return { key: keyFor(id), cursor: lastRow ? lastRow.get(id).n ?? 0 : undefined,
        acu: counter(value.total_acu_cost), credits: counter(value.total_credit_cost) };
    });
    return { status: explicit.length ? 'selected' : 'connected', samples, ids, file };
  } finally {
    db.close();
  }
}

export function devinRequests({ file, ids, samples }, before, start) {
  if (!ids?.length || !samples.every(({ cursor }) => Number.isSafeInteger(cursor))) return [];
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const query = db.prepare(`SELECT
      json_extract(chat_message,'$.metadata.request_id') AS request,
      json_extract(chat_message,'$.metadata.started_generation_at') AS started,
      json_extract(chat_message,'$.metadata.metrics.context_input_tokens') AS input,
      json_extract(chat_message,'$.metadata.metrics.output_tokens') AS output,
      json_extract(chat_message,'$.metadata.generation_model') AS model,
      json_extract(chat_message,'$.metadata.metrics.cache_read_tokens') AS cached
      FROM message_nodes WHERE session_id=? AND row_id>? AND row_id<=?
      AND json_valid(chat_message) ORDER BY row_id`);
    const calls = new Map();
    const tokens = (n) => Number.isSafeInteger(n) && n >= 0;
    for (const id of ids) {
      const key = keyFor(id);
      const previous = before?.find((sample) => sample.key === key);
      const low = previous?.cursor ?? 0;
      const high = samples.find((sample) => sample.key === key)?.cursor;
      if (!tokens(low) || !tokens(high) || high < low) return [];
      for (const row of query.iterate(id, low, high)) {
        const at = Date.parse(row.started);
        if (typeof row.request !== 'string' || !row.request || !Number.isFinite(at) || at < start ||
            !tokens(row.input) || !tokens(row.output)) continue;
        const spanId = keyFor(`${id}\0${row.request}`);
        calls.set(spanId, { name: 'chat', start: at, spanId, attributes: {
          'gen_ai.usage.input_tokens': row.input, 'gen_ai.usage.output_tokens': row.output,
          'gen_ai.usage.cache_read.input_tokens': tokens(row.cached) && row.cached <= row.input ? row.cached : null,
          'gen_ai.response.model': typeof row.model === 'string' && /^[\w.:/-]{1,80}$/.test(row.model) ? row.model : null,
        } });
        if (calls.size > 5000) throw new Error('Devin usage exceeds the 5000-call limit');
      }
    }
    return [...calls.values()];
  } finally {
    db.close();
  }
}

export function devinCost(calls) {
  const first = calls.findIndex((call) => call.devinAfter?.length);
  if (first < 0) return undefined;
  const samples = calls.slice(first).map((call) => call.devinAfter);
  const baseline = samples[0];
  const delta = (key) => {
    if (samples.length < 2) return null;
    let total = 0;
    for (const initial of baseline) {
      let last = initial[key];
      if (counter(last) == null) return null;
      for (const sample of samples) {
        const n = sample?.length === baseline.length ? sample.find((entry) => entry.key === initial.key)?.[key] : null;
        if (counter(n) == null || n < last) return null;
        last = n;
      }
      total += last - initial[key];
    }
    return Number(total.toFixed(8));
  };
  return { acu: delta('acu'), credits: delta('credits'), partial: true };
}
