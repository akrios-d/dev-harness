import { sharedMetrics } from './telemetry-task-log.mjs';
import { SUMMARY_KEYS } from './telemetry-zip.mjs';

export const METRIC_LABELS = {
  wallMs: 'Wall time (ms)', retries: 'Recorded corrections', errors: 'Recorded error events',
  reportedCallCount: 'Reported model calls', inputTokens: 'Input tokens', outputTokens: 'Output tokens',
  cacheReadTokens: 'Cache read tokens', cacheWriteTokens: 'Cache write tokens', reasoningTokens: 'Reasoning tokens',
  totalNanoAiu: 'Nano AIU', reportedDurationMs: 'Reported model call time (ms)',
};

const usageMetrics = new Set(Object.keys(METRIC_LABELS).slice(3));
const errorStatuses = new Set(['fail', 'failed', 'no-go', 'blocked', 'error', 'interrupted']);

function eventError(event) {
  return [event.status, event.outcome].some((value) => errorStatuses.has(value?.toLowerCase()));
}

function isError(event) {
  return event.kind !== 'run-end' && eventError(event);
}

export function runMetrics(report) {
  return {
    wallMs: report.durationMs,
    retries: report.endedAt ? report.counts.correction : null,
    errors: report.endedAt ? report.events.filter(isError).length : null,
    reportedCallCount: report.usage.reportedCallCount,
    ...report.usage.totals,
  };
}

function cohort(report) {
  if (!report.benchmark) return null;
  return JSON.stringify([report.repo, report.change, report.contractVersion, report.benchmark]);
}

export function compareReports(before, after, baseline = null) {
  const compatible = !baseline && !!before?.endedAt && !!after.endedAt && !!cohort(before) && cohort(before) === cohort(after);
  const sameUsageSource = !baseline && !!before?.usage.source && before.usage.source === after.usage.source;
  const a = baseline?.metrics ?? runMetrics(before);
  const b = baseline ? sharedMetrics(after) : runMetrics(after);
  const labels = baseline ? SUMMARY_KEYS.map((key) => [key, ({
    tokens: 'Model tokens', retries: 'Retried agent dispatches', chars: 'Dispatch characters', waitMs: 'Decision wait (ms)',
    retryMs: 'Retry windows (ms)', peak: 'Peak context tokens', retryTokens: 'Attributed retry tokens', fixed: 'Harness input tokens',
  })[key] ?? METRIC_LABELS[key]]) : Object.entries(METRIC_LABELS);
  const rows = labels.flatMap(([key, label]) => {
    if (!Number.isFinite(a[key]) || !Number.isFinite(b[key])) return [];
    const delta = b[key] - a[key];
    const percent = a[key] ? 100 * (delta / a[key]) : null;
    const regressed = compatible && (!usageMetrics.has(key) || sameUsageSource) && delta > 0
      && (key === 'retries' || key === 'errors' || b[key] >= 1.2 * a[key]);
    return [{ key, label, before: a[key], after: b[key], delta, percent: Number.isFinite(percent) ? percent : null, regressed }];
  });
  return {
    compatible, importedBaseline: !!baseline, sameUsageSource,
    lostPass: compatible && before.outcome === 'PASS' && !!after.outcome && after.outcome !== 'PASS',
    rows,
  };
}

function signals(report) {
  const byLabel = new Map();
  for (const event of report.events) {
    const label = ({
      'stage-end': `Stage: ${event.stage}`, 'agent-end': `Agent: ${event.agent}`,
      gate: `Gate: ${event.gate}`, 'gate-end': `Gate: ${event.gate}`,
      correction: `Stage: ${event.stage}`, 'observed-end': `${event.actor}: ${event.activity}`,
    })[event.kind];
    if (!label) continue;
    const row = byLabel.get(label) ?? { label, errors: 0, retries: 0, durationMs: null };
    if (isError(event)) row.errors += 1;
    if (event.kind === 'correction') row.retries += 1;
    if (event.durationMs != null) row.durationMs = (row.durationMs ?? 0) + event.durationMs;
    byLabel.set(label, row);
  }
  return byLabel.values();
}

export function buildHistory(reports) {
  const sorted = [...reports].sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.file.localeCompare(b.file));
  const closed = sorted.filter((report) => report.endedAt);
  const scored = closed.filter((report) => report.outcome);
  const passed = scored.filter((report) => report.outcome === 'PASS').length;
  const times = closed.map((report) => report.durationMs).filter(Number.isFinite).sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const rankings = new Map();
  for (const report of closed) {
    for (const { label, errors, retries, durationMs } of signals(report)) {
      const row = rankings.get(label) ?? { label, errorRuns: 0, errors: 0, retries: 0, durationMs: null, timedRuns: 0 };
      row.errorRuns += Number(errors > 0);
      row.errors += errors;
      row.retries += retries;
      if (durationMs != null) {
        row.durationMs = (row.durationMs ?? 0) + durationMs;
        row.timedRuns += 1;
      }
      rankings.set(label, row);
    }
  }
  const prior = new Map();
  const runs = sorted.map((report) => {
    const key = cohort(report);
    const previous = report.endedAt && key ? prior.get(key) : null;
    const comparison = previous ? compareReports(previous, report) : null;
    if (report.endedAt && key) prior.set(key, report);
    return { report, previous: previous ?? null, comparison };
  }).reverse();
  return {
    runs, closed: closed.length, scored: scored.length, passed,
    passRate: scored.length ? passed / scored.length : null,
    medianMs: times.length ? (times[mid] + times[Math.floor((times.length - 1) / 2)]) / 2 : null,
    rankings: [...rankings.values()],
  };
}
