import { createHash } from 'node:crypto';
import { compare, profile, signals } from './frontend-telemetry/insights.mjs';
import { dashboardData } from './telemetry-task-log.mjs';
import { SUMMARY_KEYS } from './telemetry-zip.mjs';

export function cohort(report) {
  if (!report.benchmark) return undefined;
  return createHash('sha256').update(JSON.stringify([report.repo, report.change, report.contractVersion, report.benchmark])).digest('hex').slice(0, 16);
}

export function compareReports(before, after, baseline = null) {
  const result = compare(baseline ?? runCard(before), runCard(after));
  const rows = result.rows.sort((a, b) => SUMMARY_KEYS.indexOf(a.key) - SUMMARY_KEYS.indexOf(b.key));
  return { compatible: result.compatible, importedBaseline: !!baseline, lostPass: result.lostPass,
    rows: rows.map(({ a, b, regression, ...row }) => ({ ...row, before: a, after: b, regressed: regression })) };
}

export function runCard(report, data = dashboardData(report)) {
  const { metrics } = profile(data);
  return { run: data.run, start: data.start, status: data.status, wallMs: data.wallMs, tokens: metrics.tokens,
    metrics, cohort: cohort(report), closed: data.closed, signals: signals(data.rows, data.activity) };
}
