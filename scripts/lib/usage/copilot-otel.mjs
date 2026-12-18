const number = (value) => {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const anyValue = (value) => (
  value && typeof value === 'object' && !Array.isArray(value)
    ? value.intValue ?? value.doubleValue ?? value.stringValue ?? value.boolValue ?? null
    : value
);

const attributes = (value) => (
  Array.isArray(value)
    ? Object.fromEntries(value.map((item) => [item.key, anyValue(item.value)]))
    : value && typeof value === 'object' ? value : {}
);

export function spanTime(value) {
  if (value == null) return null;
  if (Array.isArray(value)) {
    const seconds = number(value[0]);
    return seconds == null ? null : seconds * 1000 + (number(value[1]) ?? 0) / 1e6;
  }
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed > 1e17 ? parsed / 1e6 : parsed > 1e14 ? parsed / 1e3 : parsed > 1e11 ? parsed : parsed * 1000;
}

function normalizeSpan(span) {
  if (!span || typeof span !== 'object' || typeof span.name !== 'string') return null;
  const attrs = attributes(span.attributes);
  const start = spanTime(span.startTimeUnixNano ?? span.startTime ?? span.start);
  if (start == null) return null;
  const operation = attrs['gen_ai.operation.name'] ?? span.name.split(' ')[0];
  const metric = (name) => number(attrs[name]);
  return {
    at: start,
    operation,
    model: attrs['gen_ai.response.model'] ?? attrs['gen_ai.request.model'] ?? null,
    agent: attrs['gen_ai.agent.name'] ?? null,
    inputTokens: metric('gen_ai.usage.input_tokens'),
    outputTokens: metric('gen_ai.usage.output_tokens'),
    cacheReadTokens: metric('gen_ai.usage.cache_read.input_tokens'),
    cacheWriteTokens: metric('gen_ai.usage.cache_creation.input_tokens'),
    reasoningTokens: metric('gen_ai.usage.reasoning.output_tokens') ?? metric('gen_ai.usage.reasoning_tokens'),
    context: metric('harness.context.tokens'),
    fixed: metric('harness.context.fixed_tokens'),
    limit: metric('harness.context.limit'),
    totalNanoAiu: null,
    reportedDurationMs: null,
  };
}

function collect(value, spans) {
  if (Array.isArray(value)) {
    for (const item of value) collect(item, spans);
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value.resourceSpans)) {
    for (const resource of value.resourceSpans) {
      for (const scope of resource.scopeSpans ?? resource.instrumentationLibrarySpans ?? []) {
        for (const span of scope.spans ?? []) collect(span, spans);
      }
    }
    return;
  }
  const span = normalizeSpan(value);
  if (span) spans.push(span);
}

export function parseCopilotOtel(text) {
  const spans = [];
  try {
    collect(JSON.parse(text), spans);
    return spans;
  } catch {
    // The file exporter writes JSON lines; a partial trailing line is ignored.
  }
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    try { collect(JSON.parse(line), spans); } catch { /* Ignore malformed or unrelated lines. */ }
  }
  return spans;
}

export function modelCalls(spans) {
  return spans.filter((span) => span.operation === 'chat' && (
    span.model != null || span.inputTokens != null || span.outputTokens != null ||
    span.cacheReadTokens != null || span.cacheWriteTokens != null || span.reasoningTokens != null
  ));
}
