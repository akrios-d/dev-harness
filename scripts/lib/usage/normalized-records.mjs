function normalize(row, index) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`normalized usage row ${index + 1} is not an object`);
  if (typeof row.event_id !== 'string' || !row.event_id.trim()) throw new Error(`normalized usage row ${index + 1} has no event_id`);
  if (typeof row.session_id !== 'string' || !row.session_id.trim()) throw new Error(`normalized usage row ${index + 1} has no session_id`);
  if (typeof row.model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/.test(row.model)) throw new Error(`normalized usage row ${index + 1} has no safe model label`);
  const at = Date.parse(row.created_at ?? '');
  if (!Number.isFinite(at)) throw new Error(`normalized usage row ${index + 1} has an invalid created_at`);
  const metric = (key) => {
    const value = row[key];
    if (value == null) return null;
    const parsed = typeof value === 'string' && value.trim() ? Number(value) : value;
    if (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed < 0) throw new Error(`normalized usage row ${index + 1} has invalid ${key}`);
    return parsed;
  };
  return {
    at,
    operation: 'chat',
    model: row.model,
    agent: null,
    inputTokens: metric('input_tokens'),
    outputTokens: metric('output_tokens'),
    cacheReadTokens: metric('cache_read_tokens'),
    cacheWriteTokens: metric('cache_write_tokens'),
    reasoningTokens: metric('reasoning_tokens'),
    totalNanoAiu: metric('total_nano_aiu'),
    reportedDurationMs: metric('duration_ms'),
    eventId: row.event_id,
    sessionId: row.session_id,
  };
}

export function parseNormalizedUsage(text) {
  let document;
  try { document = JSON.parse(text); } catch { document = null; }
  let rows;
  if (Array.isArray(document)) rows = document;
  else if (document && typeof document === 'object' && document.source === 'assistant_usage_events' && Array.isArray(document.records)) rows = document.records;
  else {
    rows = String(text).split('\n').filter((line) => line.trim()).map((line, index) => {
      try { return JSON.parse(line); } catch { throw new Error(`normalized usage line ${index + 1} is invalid JSON`); }
    });
  }
  const normalized = rows.map(normalize);
  if (new Set(normalized.map((row) => row.sessionId)).size > 1) {
    throw new Error('normalized usage export contains multiple sessions; filter to one explicit session before import');
  }
  if (new Set(normalized.map((row) => row.eventId)).size !== normalized.length) {
    throw new Error('normalized usage export contains duplicate event_id values');
  }
  return normalized;
}

export function modelUsageRecords(records) {
  return records.filter((row) => row.operation === 'chat');
}
