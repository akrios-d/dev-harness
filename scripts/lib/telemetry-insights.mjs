import { createHash } from 'node:crypto';
import { sharedMetrics, timelineRows } from './telemetry-task-log.mjs';
import { SUMMARY_KEYS } from './telemetry-zip.mjs';

export const METRIC_LABELS = {
  wallMs: 'Wall time (ms)', tokens: 'Model tokens', retries: 'Retried agent dispatches', chars: 'Dispatch characters',
  waitMs: 'Decision wait (ms)', retryMs: 'Retry windows (ms)', errors: 'Recorded error events',
  peak: 'Peak context tokens', retryTokens: 'Attributed retry tokens', fixed: 'Harness input tokens',
};

export function cohort(report) {
  if (!report.benchmark) return undefined;
  return createHash('sha256').update(JSON.stringify([report.repo, report.change, report.contractVersion, report.benchmark])).digest('hex').slice(0, 16);
}

export function compareReports(before, after, baseline = null) {
  return compareCards(baseline ?? runCard(before), runCard(after), { importedBaseline: !!baseline });
}

export function compareCards(before, after, { importedBaseline = false } = {}) {
  const compatible = !importedBaseline && !!before.cohort && before.cohort === after.cohort && before.closed && after.closed;
  const a = before.metrics;
  const b = after.metrics;
  const labels = SUMMARY_KEYS.map((key) => [key, METRIC_LABELS[key]]);
  const rows = labels.flatMap(([key, label]) => {
    if (!Number.isFinite(a[key]) || !Number.isFinite(b[key])) return [];
    const delta = b[key] - a[key];
    const percent = a[key] ? 100 * (delta / a[key]) : null;
    const regressed = compatible && delta > 0
      && (key === 'retries' || key === 'errors' || b[key] >= 1.2 * a[key]);
    return [{ key, label, before: a[key], after: b[key], delta, percent: Number.isFinite(percent) ? percent : null, regressed }];
  });
  return {
    compatible, importedBaseline,
    lostPass: compatible && before.status === 'PASS' && !!after.status && after.status !== 'PASS',
    rows,
  };
}

function signals(report) {
  const byLabel = new Map();
  for (const event of timelineRows(report)) {
    if (!['agent', 'check', 'pipeline', 'driver'].includes(event.kind)) continue;
    const label = `${event.kind} \u00b7 ${event.name}`;
    const row = byLabel.get(label) ?? { label, errors: 0, retries: 0, ms: 0, samples: 0 };
    if (event.status === 'error') row.errors += 1;
    if (event.kind === 'agent' && event.attempt > 1) row.retries += 1;
    if (event.ms != null) { row.ms += event.ms; row.samples += 1; }
    byLabel.set(label, row);
  }
  return [...byLabel.values()];
}

export function runCard(report, metrics = sharedMetrics(report)) {
  return {
    run: report.runId, start: report.startedAt, status: report.endedAt ? report.outcome : 'open', wallMs: metrics.wallMs,
    tokens: metrics.tokens, metrics, cohort: cohort(report), closed: !!report.endedAt, signals: signals(report),
  };
}

export function buildHistory(cards) {
  const sorted = [...cards].sort((a, b) => a.start.localeCompare(b.start) || a.path.localeCompare(b.path));
  const closed = sorted.filter((card) => card.closed);
  const scored = closed.filter((card) => ['PASS', 'PARTIAL', 'FAIL', 'BLOCKED'].includes(card.status));
  const passed = scored.filter((card) => card.status === 'PASS').length;
  const times = scored.map((card) => card.wallMs).filter(Number.isFinite).sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const rankings = new Map();
  for (const card of sorted) {
    for (const { label, errors, retries, ms, samples } of card.signals) {
      const row = rankings.get(label) ?? { label, errorRuns: 0, errors: 0, retries: 0, durationMs: null, timedRuns: 0 };
      row.errorRuns += Number(errors > 0);
      row.errors += errors;
      row.retries += retries;
      if (samples) {
        row.durationMs = (row.durationMs ?? 0) + ms;
        row.timedRuns += 1;
      }
      rankings.set(label, row);
    }
  }
  const prior = new Map();
  const runs = sorted.map((card) => {
    const key = card.cohort;
    const previous = card.closed && key ? prior.get(key) : null;
    const comparison = previous ? compareCards(previous, card) : null;
    if (card.closed && key) prior.set(key, card);
    return { card, comparison };
  }).reverse();
  return {
    runs, closed: closed.length, scored: scored.length, passed,
    passRate: scored.length ? passed / scored.length : null,
    medianMs: times.length ? (times[mid] + times[Math.floor((times.length - 1) / 2)]) / 2 : null,
    rankings: [...rankings.values()],
  };
}
