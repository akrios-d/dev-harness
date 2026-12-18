import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { listReports, renderReport, TELEMETRY_DIR } from './execution-telemetry.mjs';
import { ensurePrivateDirectories, privateFile, writePrivateFile } from './private-store.mjs';
import { buildHistory, compareReports, METRIC_LABELS, runMetrics } from './telemetry-insights.mjs';
import { MAX_BASELINE_BYTES, metricsZip, parseMetricsZip } from './telemetry-zip.mjs';

const EVENT_COLUMNS = ['at', 'kind', 'stage', 'gate', 'agent', 'activity', 'actor', 'status', 'outcome', 'cycle', 'durationMs', 'note'];
const numeric = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const display = (value) => value ?? 'unavailable';
const escapeHtml = (value) => String(display(value)).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const artifactDir = (report) => report.file.slice(0, -5);
const runUrl = (report) => `${artifactDir(report).slice(TELEMETRY_DIR.length + 1).split('/').map(encodeURIComponent).join('/')}/index.html`;
const runName = (report) => `${report.changeId ?? report.userStory} / ${report.runId}`;
const flags = (comparison) => [
  ...(comparison?.lostPass ? ['Lost recorded PASS'] : []),
  ...(comparison?.rows.filter((row) => row.regressed).map((row) => row.label) ?? []),
];

function eventCsv(report) {
  const cell = (value) => {
    const text = String(value ?? '');
    const safe = /^\s*[=+\-@\t\r\n]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return ['id', ...EVENT_COLUMNS].join(',') + '\r\n' + report.events.map((event) => (
    [event.id, ...EVENT_COLUMNS.map((key) => event[key])].map(cell).join(',')
  )).join('\r\n') + '\r\n';
}

function numericSummary(report) {
  const values = runMetrics(report);
  return { schemaVersion: 1, metrics: Object.fromEntries(Object.keys(METRIC_LABELS).map((key) => (
    [key, numeric(values[key]) ? values[key] : null]
  ))) };
}

export function readBaseline(file) {
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > MAX_BASELINE_BYTES) throw new Error('baseline must be a small telemetry metrics ZIP');
  const summary = parseMetricsZip(readFileSync(file));
  const keys = Object.keys(METRIC_LABELS);
  if (!summary || summary.schemaVersion !== 1 || Object.keys(summary).length !== 2 || !summary.metrics
    || Object.keys(summary.metrics).length !== keys.length
    || !keys.every((key) => Object.hasOwn(summary.metrics, key) && (summary.metrics[key] === null || numeric(summary.metrics[key])))) {
    throw new Error('baseline contains unsupported metrics');
  }
  return summary;
}

function writeArtifacts(root, dir, artifacts) {
  const files = Object.entries(artifacts).map(([name, content]) => ({ ...privateFile(root, `${dir}/${name}`), content }));
  for (const { file, relativePath, root: base, content } of files) {
    ensurePrivateDirectories(base, relativePath);
    writePrivateFile(file, content);
  }
  return Object.fromEntries(files.map(({ relativePath }) => [basename(relativePath), relativePath]));
}

function page(title, content) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark}body{font:1rem system-ui;margin:2rem auto;padding:0 1rem;max-width:84rem}
main{display:grid;gap:1rem}h1,h2,h3,p{margin:.5rem 0}nav a{display:inline-block;margin:.3rem .8rem .3rem 0}
.scroll{overflow:auto;margin:.5rem 0 1rem}table{border-collapse:collapse;width:100%;text-align:left}
th,td{border:1px solid GrayText;padding:.4rem .65rem;vertical-align:top}th{background:Canvas}
details{padding:.65rem;border:1px solid GrayText;border-radius:.4rem}summary{cursor:pointer;font-weight:bold}
</style></head><body><main><header><h1>${escapeHtml(title)}</h1>
<p>Private execution telemetry. Observations and advisories are not gate results or approvals.</p></header>${content}</main></body></html>\n`;
}

function table(headers, rows) {
  return tableHtml(headers, rows.map((row) => row.map(escapeHtml)));
}

function tableHtml(headers, rows) {
  return `<div class="scroll"><table><thead><tr>${headers.map((cell) => `<th scope="col">${escapeHtml(cell)}</th>`).join('')}</tr></thead>
<tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function details(title, content, open = false) {
  return `<details${open ? ' open' : ''}><summary>${escapeHtml(title)}</summary>${content}</details>`;
}

function comparisonNote(comparison) {
  if (comparison.importedBaseline) return 'Imported numeric baseline. Advisories are disabled.';
  if (!comparison.compatible) return 'Runs are not in the same closed benchmark cohort. Advisories are disabled.';
  return 'Advisory only. Usage regressions require the same usage source. Check workload and coverage before drawing conclusions.';
}

export function renderComparison(comparison) {
  const findings = flags(comparison);
  return [
    '# Run comparison', '', comparisonNote(comparison), '',
    ...(findings.length ? [`Advisories: ${findings.join('; ')}.`, ''] : []),
    '| Metric | Before | After | Change | Change (%) |', '|---|---:|---:|---:|---:|',
    ...comparison.rows.map((row) => `| ${row.label} | ${row.before} | ${row.after} | ${row.delta} | ${row.percent?.toFixed(1) ?? 'unavailable'} |`),
    ...(!comparison.rows.length ? ['', 'No shared measurements.'] : []), '',
  ].join('\n');
}

function comparisonSection(comparison, previous) {
  if (!comparison) return '';
  return details(`Compare with ${previous ? runName(previous) : 'imported baseline'}`,
    `<p>${escapeHtml(comparisonNote(comparison))}</p><p>${escapeHtml(flags(comparison).join('; ') || 'No regression advisories.')}</p>`
    + (comparison.rows.length ? table(['Metric', 'Before', 'After', 'Change', 'Change (%)', 'Advisory'], comparison.rows.map((row) => [
      row.label, row.before, row.after, row.delta, row.percent?.toFixed(1), row.regressed ? 'Regression' : '',
    ])) : '<p>No shared measurements.</p>'), true);
}

function runPage(report, comparison, previous) {
  const usage = report.usage;
  const breakdown = (rows) => table(['Name', 'Imported calls', 'Input', 'Output', 'Cache read', 'Cache write', 'Reasoning', 'Nano AIU', 'Call time (ms)', 'Estimated cost'],
    rows.map((row) => [row.unassigned ? '(unassigned)' : row.name, row.calls, row.inputTokens, row.outputTokens, row.cacheReadTokens, row.cacheWriteTokens,
      row.reasoningTokens, row.totalNanoAiu, row.reportedDurationMs, row.costEstimate?.amount == null ? null : `${row.costEstimate.amount} ${row.costEstimate.currency}`]));
  const timing = table(['Type', 'Name', 'Activity time (ms)'], [
    ...report.stages.map((row) => ['Stage', row.stage, row.durationMs]),
    ...report.agents.map((row) => ['Agent', row.agent, row.durationMs]),
  ]);
  const gates = table(['Gate', 'Status', 'Outcome', 'Time (ms)'], report.gates.map((row) => [row.gate, row.status, row.outcome, row.durationMs]));
  return page(runName(report), `
<nav><a href="../../index.html">Run history</a><a href="task-log.md">Markdown</a><a href="task-log.json">JSON</a><a href="events.csv">CSV</a><a href="metrics.zip">Metrics ZIP</a></nav>
<p>${escapeHtml(report.startedAt)} | ${escapeHtml(report.endedAt ? (report.outcome ?? 'Closed, outcome not recorded') : 'Running')} | Benchmark: ${escapeHtml(report.benchmark)}</p>
${details('Run summary', table(['Metric', 'Value'], [...Object.entries(runMetrics(report)).map(([key, value]) => [METRIC_LABELS[key], value]),
    ['Usage source', usage.source], ['Imported records', usage.importedCallCount], ['Models', usage.models.join(', ') || null],
    ['Estimated cost', usage.costEstimate.amount == null ? null : `${usage.costEstimate.amount} ${usage.costEstimate.currency}`]]), true)}
${comparisonSection(comparison, previous)}
${details('Usage by agent', breakdown(usage.byAgent), true)}
${details('Usage by stage', breakdown(usage.byStage))}
${details('Usage by gate', breakdown(usage.byGate))}
${details('Stage and agent timings', timing)}
${details('Recorded gate results', gates)}
${details('Event timeline (latest first)', table(EVENT_COLUMNS, [...report.events].reverse().map((event) => EVENT_COLUMNS.map((key) => event[key]))), true)}`);
}

export function writeTaskLog(root, report) {
  return writeArtifacts(root, artifactDir(report), {
    'task-log.md': renderReport(report), 'task-log.json': `${JSON.stringify(report, null, 2)}\n`,
  });
}

export function publishDashboard(root, report, { previous = null, baseline = null } = {}) {
  const comparison = previous || baseline ? compareReports(previous, report, baseline) : null;
  return writeArtifacts(root, artifactDir(report), {
    'task-log.md': renderReport(report), 'task-log.json': `${JSON.stringify(report, null, 2)}\n`,
    'index.html': runPage(report, comparison, previous),
    'events.csv': eventCsv(report),
    'metrics.zip': metricsZip(numericSummary(report)),
  });
}

export function publishHistory(root) {
  const history = buildHistory(listReports(root));
  const dates = new Map();
  for (const row of history.runs) {
    const date = row.report.startedAt.slice(0, 10);
    if (!dates.has(date)) dates.set(date, []);
    dates.get(date).push(row);
    publishDashboard(root, row.report, { previous: row.previous });
  }
  const ranking = (title, key) => details(title, table(['Activity', 'Runs with errors', 'Errors', 'Retries', 'Observed time (ms)', 'Timed runs'],
    history.rankings.filter((row) => row[key] != null).sort((a, b) => b[key] - a[key] || a.label.localeCompare(b.label))
      .map((row) => [row.label, row.errorRuns, row.errors, row.retries, row.durationMs, row.timedRuns])));
  const timeline = [...dates].map(([date, rows]) => details(date, tableHtml(['Run', 'Outcome', 'Benchmark', 'Wall time (ms)', 'Advisories'],
    rows.map(({ report, comparison }) => [
      `<a href="${escapeHtml(runUrl(report))}">${escapeHtml(runName(report))}</a>`,
      escapeHtml(report.endedAt ? (report.outcome ?? 'Unscored') : 'Running'), escapeHtml(report.benchmark),
      escapeHtml(report.durationMs), escapeHtml(flags(comparison).join('; ') || 'None'),
    ])), true)).join('\n');
  const html = page('Execution telemetry history', `
<p>${history.closed} closed runs; ${history.scored} with explicit outcomes. Pass rate:
${history.passRate == null ? 'unavailable' : `${(history.passRate * 100).toFixed(1)}% (${history.passed}/${history.scored})`}.
Median wall time: ${display(history.medianMs)} ms.</p>
<p>Rankings count recorded events in closed runs; activity times may overlap. Missing coverage is not proof of successful execution.</p>
${ranking('Rank by runs with errors', 'errorRuns')}${ranking('Rank by retries', 'retries')}${ranking('Rank by observed time', 'durationMs')}
<h2>Runs by date (UTC)</h2>${timeline || '<p>No runs recorded.</p>'}`);
  return writeArtifacts(root, TELEMETRY_DIR, { 'index.html': html });
}
