const isActivityLabel = (v) => typeof v === 'string' && /^[a-zA-Z0-9._:/ -]{1,90}$/.test(v) && !!v.trim();

// Keep only aggregates. Never copy stdout, arguments, file names or task prompts to the archive index.
export function signals(rows, activity) {
  const values = new Map();
  for (const x of [...rows, ...activity]) {
    if (!['agent', 'check', 'pipeline', 'driver'].includes(x?.kind) || !isActivityLabel(x.name)) continue;
    const label = x.kind + ' · ' + x.name;
    const v = values.get(label) ?? { label, errors: 0, retries: 0, ms: 0, samples: 0 };
    if (x.status === 'error') v.errors++;
    if (x.kind === 'agent' && x.attempt > 1) v.retries++;
    if (Number.isFinite(x.ms) && x.ms >= 0) { v.ms += Math.round(x.ms); v.samples++; }
    values.set(label, v);
  }
  return [...values.values()];
}

// Embedded in the offline report. Count affected runs once per activity, including recovered failures.
export function summarize(runs) {
  const stages = new Map();
  const elapsed = [];
  let passed = 0, closed = 0, measured = 0, tokens = 0, retried = 0, covered = 0;
  for (const run of runs) {
    if (['PASS','PARTIAL','FAIL','BLOCKED'].includes(run.status)) {
      closed++;
      if (run.status === 'PASS') passed++;
      if (Number.isFinite(run.wallMs) && run.wallMs >= 0) elapsed.push(run.wallMs);
    }
    if (Number.isFinite(run.tokens) && run.tokens >= 0) { measured++; tokens += run.tokens; }
    if (!Array.isArray(run.signals) || !run.signals.length) continue;
    covered++;
    if (run.signals.some(x => x.retries > 0)) retried++;
    for (const x of run.signals) {
      const row = stages.get(x.label) ?? { label: x.label, errors: 0, retries: 0, ms: 0, samples: 0, affected: 0 };
      for (const k of ['errors','retries','ms','samples']) row[k] += x[k];
      if (x.errors) row.affected++;
      stages.set(x.label, row);
    }
  }
  elapsed.sort((a,b) => a - b);
  const mid = Math.floor(elapsed.length / 2);
  const median = elapsed.length ? (elapsed[mid] + elapsed[Math.floor((elapsed.length - 1) / 2)]) / 2 : null;
  return { passed, closed, measured, tokens: measured ? tokens : null, retried, covered, median, stages: [...stages.values()] };
}

// This pure projection also runs inside the offline HTML. Account for overlap once.
export function profile(data) {
  const events = [...data.rows, ...data.activity];
  const agents = data.rows.filter(r => r.kind === 'agent');
  const elapsed = data.wallMs;
  const start = Date.parse(data.start);
  const timed = Number.isFinite(start) && Number.isFinite(elapsed) && elapsed >= 0;
  const buckets = ['Decision wait','Dependency wait','Tools','QA','Agent window','Driver','Unattributed'];
  const times = buckets.map(() => 0);
  const active = buckets.map(() => 0);
  const points = [];
  let overlap = 0, retryMs = 0, retries = 0, cursor = 0;
  if (timed) for (const e of events) {
    const k = ['person','dependency','tool','check','agent','driver'].indexOf(e.kind);
    const slot = e.kind === 'pipeline' ? 3 : k;
    const a = Date.parse(e.at) - start;
    if (slot < 0 || !Number.isFinite(a) || !(e.ms > 0) || a >= elapsed || a + e.ms <= 0) continue;
    const retry = e.kind === 'agent' && e.attempt > 1 ? 1 : 0;
    points.push([Math.max(0,a),slot,1,retry],[Math.min(elapsed,a+e.ms),slot,-1,-retry]);
  }
  for (const [t,k,change,delta] of points.sort((a,b) => a[0]-b[0])) {
    const index = active.findIndex(n => n > 0);
    times[index < 0 ? 6 : index] += t - cursor;
    if (active[4] > 1) overlap += t - cursor;
    if (retries) retryMs += t - cursor;
    cursor = t;
    active[k] += change;
    retries += delta;
  }
  if (timed) times[6] += elapsed - cursor;
  const inputs = agents.filter(a => a.input);
  const calls = data.metering ?? [];
  const peak = key => calls.reduce((best,c) => c[key] != null && (!best || c[key] > best[key]) ? c : best, null);
  const sum = (rows, key) => rows.length && rows.every(x => Number.isFinite(x[key])) ? rows.reduce((a,x) => a+x[key],0) : null;
  const attempts = calls.filter(c => c.attempt > 1);
  const retryTokens = attempts.length && attempts.every(x => x.input != null && x.output != null) ?
    sum(attempts,'input') + sum(attempts,'output') : null;
  const complete = calls.every(c => c.input != null && c.output != null);
  const tokens = complete && data.usage.length && data.usage.every(x => Number.isFinite(x.input) && Number.isFinite(x.output)) ?
    sum(data.usage,'input') + sum(data.usage,'output') : null;
  const known = calls.filter(c => c.fixed != null && c.input != null && c.fixed <= c.input);
  const fixed = known.length === calls.length ? sum(known,'fixed') : null;
  const retryRows = agents.filter(a => a.attempt > 1);
  const coverage = agents.every(a => a.attempt != null);
  const pendingWait = events.some(e => e.kind === 'person' && e.ms == null && ['running','waiting','interrupted'].includes(e.status));
  const metrics = { fixed, wallMs: timed ? elapsed : null, tokens, retries: coverage ? retryRows.length : null,
    chars: data.inventory?.missing || inputs.length !== agents.length ? null : sum(inputs.map(x => x.input),'total'),
    waitMs: timed && !pendingWait ? times[0] : null,
    retryMs: timed && coverage && retryRows.every(r => r.ms != null) ? retryMs : null,
    errors: events.filter(e => ['error','interrupted'].includes(e.status)).length,
    peak: peak('context')?.context ?? null, retryTokens: calls.some(c => c.attempt == null) ? null : retryTokens };
  const notes = [];
  if (data.inventory?.missing) notes.push(data.inventory.missing + ' input files unavailable. Dispatch totals excluded from comparisons.');
  if (data.inventory?.duplicateChars) notes.push(data.inventory.duplicateChars + ' characters in identical repeated briefs or packets at snapshot time.');
  if (data.repeated) notes.push(data.repeated + ' repeated brief or packet references. Check whether the executor caches them.');
  if (data.sameFailure) notes.push(data.sameFailure + ' fix cycles repeated the same failure.');
  if (timed && times[0] > elapsed / 3) notes.push('Waiting for decisions occupied more than a third of elapsed time.');
  if (inputs.some(a => a.input.total > 20000)) notes.push('A dispatch exceeds 20,000 characters. Inspect its packet.');
  if (calls.some(c => c.limit > 0 && c.context >= .8*c.limit)) notes.push('A reported context reached 80% of its limit.');
  if (metrics.errors) notes.push(metrics.errors + ' error or interruption events. Inspect the timeline for recoveries.');
  const byInput = calls.filter(c => c.input != null);
  const mix = [byInput[0],peak('input')].map(c => c && c.fixed != null && c.fixed <= c.input ? { fixed:c.fixed, rest:c.input-c.fixed } : null);
  if (!complete) notes.push('Partial usage. Totals require both input and output for every recorded call.');
  return { metrics, mix, times: timed ? Object.fromEntries(buckets.map((name,i) => [name,times[i]])) : {},
    overlap, notes, inputs, peakInput: peak('input')?.input ?? null, limit: peak('context')?.limit ?? null };
}

export function compare(before, after) {
  const compatible = !!before?.cohort && before.cohort === after?.cohort && before.closed && after.closed;
  const rows = [];
  for (const [key,label] of Object.entries({ wallMs:'Duration',tokens:'Model tokens',fixed:'Harness input',chars:'Dispatch characters',retries:'Retries',
    errors:'Error events',waitMs:'Decision wait',retryMs:'Retry windows',retryTokens:'Attributed retry tokens',peak:'Peak context' })) {
    const a = before?.metrics?.[key], b = after?.metrics?.[key];
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const delta = b-a;
    const percent = a ? Math.round(100*delta/a) : null;
    const regression = compatible && delta > 0 && (['errors','retries'].includes(key) || b >= 1.2*a);
    rows.push({ key,label,a,b,delta,percent,regression });
  }
  return { compatible, rows, lostPass: compatible && before.status === 'PASS' && !!after.status && after.status !== 'PASS' };
}
