// Local OTLP/HTTP JSON receiver; only usage counters and hashed request IDs are retained.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { posix } from 'node:path';
import { appendPrivateLines, readPrivateJson, privateFile } from '../private-store.mjs';
import { spanTime } from './copilot-usage.mjs';

export const DEVIN_USAGE = 'devin-usage.jsonl';
const fields = (list = []) => Object.fromEntries(list.map(({ key, value }) => [
  key, value?.stringValue ?? value?.intValue ?? value?.doubleValue,
]));
const count = (value) => {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

function usageRecords(body, sessions) {
  if (!Array.isArray(body.resourceLogs)) throw new Error('Expected resourceLogs');
  const rows = [];
  for (const resource of body.resourceLogs) {
    const defaults = fields(resource.resource?.attributes);
    for (const scope of resource.scopeLogs ?? []) for (const log of scope.logRecords ?? []) {
      const a = { ...defaults, ...fields(log.attributes) };
      if ((log.eventName ?? a['event.name'] ?? a.event_name ?? log.body?.stringValue) !== 'api_request') continue;
      const session = a['session.id'] ?? a.session_id ?? a['gen_ai.conversation.id'];
      if (!sessions.has(session)) continue;
      const start = spanTime(log.timeUnixNano);
      const input = count(a['gen_ai.usage.input_tokens'] ?? a.input_tokens);
      const output = count(a['gen_ai.usage.output_tokens'] ?? a.output_tokens);
      if (start == null || start <= 0 || (input == null && output == null)) continue;
      const id = a['request.id'] ?? a.request_id ?? log.spanId;
      rows.push({ name: 'chat', start, spanId: id ? createHash('sha256').update(`${session}\0${id}`).digest('hex') : undefined,
        attributes: { 'gen_ai.usage.input_tokens': input, 'gen_ai.usage.output_tokens': output } });
    }
  }
  return rows;
}

export async function serveCollector(root, statePath, port, sessions = (process.env.HARNESS_DEVIN_SESSIONS ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
  if (!sessions.length) throw new Error('Set HARNESS_DEVIN_SESSIONS to the sessions for this run.');
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new Error('invalid collector port');
  const selected = new Set(sessions);
  const server = createServer(async (req, res) => {
    const end = (status) => res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end('{}');
    if (req.method !== 'POST' || req.url !== '/v1/logs' || req.headers.origin ||
      req.headers.host !== `127.0.0.1:${server.address().port}`) return end(404);
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '') || req.headers['content-encoding']) return end(415);
    let rows;
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1024 * 1024) { end(413); break; }
        chunks.push(chunk);
      }
      if (res.writableEnded) return;
      rows = usageRecords(JSON.parse(Buffer.concat(chunks).toString()), selected);
    } catch {
      if (!res.writableEnded) end(400);
      return;
    }
    try {
      const state = readPrivateJson(privateFile(root, statePath).file, 'collector run state');
      if (state.finishedAt) return end(409);
      const matching = rows.filter((row) => row.start >= Date.parse(state.createdAt) && row.start <= Date.now());
      if (matching.length) appendPrivateLines(root, `${posix.dirname(statePath)}/${DEVIN_USAGE}`, matching);
      end(200);
    } catch (error) {
      console.error(`devin-collector: ${error.message}`);
      end(500);
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(port), '127.0.0.1', resolve);
  });
  return { server, url: `http://127.0.0.1:${server.address().port}/v1/logs` };
}
