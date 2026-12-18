import { createHash } from 'node:crypto';

export function readDevinUsage(file, session, from, to) {
  const Database = process.getBuiltinModule?.('node:sqlite')?.DatabaseSync;
  if (!Database) throw new Error('Devin usage requires Node with node:sqlite');
  if (!file || !session) throw new Error('set HARNESS_DEVIN_DB and HARNESS_DEVIN_SESSION explicitly');
  const db = new Database(file, { readOnly: true });
  try {
    const calls = new Map();
    const metric = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
    const statements = db.prepare(`
      SELECT json_extract(chat_message, '$.metadata.request_id') AS request,
        json_extract(chat_message, '$.metadata.started_generation_at') AS started,
        json_extract(chat_message, '$.metadata.generation_model') AS model,
        json_extract(chat_message, '$.metadata.metrics.context_input_tokens') AS input,
        json_extract(chat_message, '$.metadata.metrics.output_tokens') AS output,
        json_extract(chat_message, '$.metadata.metrics.cache_read_tokens') AS cached
      FROM message_nodes WHERE session_id = ? AND json_valid(chat_message)
      ORDER BY row_id`);
    for (const row of statements.iterate(session)) {
      const at = Date.parse(row.started);
      if (typeof row.request !== 'string' || !row.request || !Number.isFinite(at) || at < from || at > to) continue;
      const key = createHash('sha256').update(JSON.stringify([session, row.request])).digest('hex');
      const previous = calls.get(key);
      if (previous && previous.at !== at) throw new Error('Devin request copies disagree on their start time');
      calls.set(key, {
        at, model: row.model ?? previous?.model ?? null,
        inputTokens: metric(row.input) ?? previous?.inputTokens ?? null,
        outputTokens: metric(row.output) ?? previous?.outputTokens ?? null,
        cacheReadTokens: metric(row.cached) ?? previous?.cacheReadTokens ?? null,
      });
      if (calls.size > 5000) throw new Error('Devin usage exceeds the 5000-call limit');
    }
    return [...calls.values()];
  } finally {
    db.close();
  }
}
