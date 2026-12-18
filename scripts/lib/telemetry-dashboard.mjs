import { lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, posix } from 'node:path';
import { listReports, TELEMETRY_DIR } from './execution-telemetry.mjs';
import { ensurePrivateDirectories, privateFile, readPrivateJson, writePrivateFile } from './private-store.mjs';
import { buildHistory, cohort, compareReports, METRIC_LABELS, runCard } from './telemetry-insights.mjs';
import { MAX_BASELINE_BYTES, metricsZip, parseMetricsZip } from './telemetry-zip.mjs';
import { buildTaskLog, eventCsv, renderTaskLog, runProfile, screenMetrics, serializeTaskLog, timelineRows } from './telemetry-task-log.mjs';

const display = (value) => value ?? 'unavailable';
const escapeHtml = (value) => String(display(value)).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const artifactDir = (report) => posix.dirname(report.file);
function archiveSlot(report) {
  const date = new Date(report.startedAt);
  const local = new Date(+date - date.getTimezoneOffset() * 60_000).toISOString();
  const hash = createHash('sha256').update(report.runId + date.toISOString()).digest('hex').slice(0, 12);
  return `${local.slice(0, 10)}/${local.slice(11, 19).replaceAll(':', '-')}-${hash}`;
}
const runName = (report) => `${report.change} / ${report.runId}`;
const flags = (comparison) => [
  ...(comparison?.lostPass ? ['Lost recorded PASS'] : []),
  ...(comparison?.rows.filter((row) => row.regressed).map((row) => row.label) ?? []),
];

export function readBaseline(file) {
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > MAX_BASELINE_BYTES) throw new Error('baseline must be a small telemetry metrics ZIP');
  return parseMetricsZip(readFileSync(file));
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
  return 'Advisory only. Check workload, usage source and coverage before drawing conclusions.';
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

function runPage(report, log, comparison, previous, { metrics, times }) {
  const names = Object.keys(metrics);
  const screens = screenMetrics(report);
  const exports = `../../../run/${encodeURIComponent(report.runId)}`;
  return page(runName(report), `
<nav><a href="../../index.html">Run history</a><a href="${exports}/resume-task-log.md">Markdown</a><a href="${exports}/resume-task-log.json">JSON</a><a href="${exports}/timeline.csv">CSV</a><a href="${exports}/metrics.zip">Metrics ZIP</a></nav>
<p>${escapeHtml(report.startedAt)} | ${escapeHtml(report.endedAt ? (report.outcome ?? 'Closed, outcome not recorded') : 'Running')} | Benchmark: ${escapeHtml(report.benchmark)}</p>
${details('Run summary', table(['Metric', 'Value'], Object.entries(metrics).map(([key, value]) => [METRIC_LABELS[key] ?? key, value])), true)}
${details('Wall time allocation', table(['Activity', 'Duration (ms)'], Object.entries(times)))}
${comparisonSection(comparison, previous)}
${details('Usage by agent', table(['Agent', 'Calls', 'Input', 'Output', 'Cache read', 'Cache write'],
    (log.tokens.perAgent ?? []).map((row) => [row.agent, row.calls, row.input, row.output, row.cacheRead, row.cacheWrite])), true)}
${details('Screens', table(['Screen', ...names], screens.map(({ screen, metrics }) => [screen, ...names.map((key) => metrics[key])])))}
${details('Event timeline (latest first)', table(['Time', 'Kind', 'Name', 'Duration (ms)', 'Status'], [...timelineRows(report)].reverse()
    .map(({ at, kind, name, ms, status }) => [at, kind, name, ms, status])), true)}`);
}

function taskLogFiles(report, log = buildTaskLog(report)) {
  return {
    'resume-task-log.md': renderTaskLog(log, `${artifactDir(report)}/resume-task-log.json`),
    'resume-task-log.json': serializeTaskLog(log),
  };
}

export function writeTaskLog(root, report) {
  return writeArtifacts(root, artifactDir(report), taskLogFiles(report));
}

function publishRun(root, report, { previous = null, baseline = null } = {}) {
  const comparison = previous || baseline ? compareReports(previous, report, baseline) : null;
  const profile = runProfile(report);
  const log = buildTaskLog(report);
  const data = {
    run: log.run, flow: log.flow, start: log.header.start, end: log.header.end, wallMs: log.header.wallMs,
    calls: log.header.calls, dispatches: log.header.dispatches, status: log.header.result, closed: !log.partial,
    rows: timelineRows(report).filter((row) => !row.observed).map(({ kind, name, at, ms, attempt, taskId, input, status }) => (
      { kind, name, at, ms, attempt, taskId, input, status }
    )),
    usage: (log.tokens.perAgent ?? []).map(({ agent, calls, input, output, cacheRead, how, attribution }) => (
      { agent, calls, input, output, cacheRead, how, attribution }
    )),
    repeated: null, sameFailure: null, inventory: log.inventory, metering: log.tokens.metering ?? [],
    writes: log.agents.map((agent) => ({ agent: agent.role, count: null })),
    cohort: cohort(report),
  };
  const card = runCard(report, profile.metrics);
  const files = writeArtifacts(root, artifactDir(report), {
    ...taskLogFiles(report, log),
    'timeline.csv': eventCsv(report),
    'metrics.zip': metricsZip(profile.metrics),
  });
  const observations = report.events.filter((event) => event.observationId).map((event) => JSON.stringify({
    time: event.at, event: event.kind.slice('observed-'.length), id: event.observationId, group: event.actor,
    name: event.activity, ...(event.kind === 'observed-end' ? { status: event.status, ms: event.durationMs } : {}),
  }));
  return { ...files, ...writeArtifacts(root, `${TELEMETRY_DIR}/${archiveSlot(report)}`, {
    'index.html': runPage(report, log, comparison, previous, profile),
    'summary.json': JSON.stringify(data),
    'card.json': JSON.stringify(card),
    ...(observations.length ? { 'activity.jsonl': `${observations.join('\n')}\n` } : {}),
  }) };
}

function archiveCards(root) {
  const anchor = privateFile(root, `${TELEMETRY_DIR}/index.html`).file;
  const archive = posix.dirname(anchor);
  if (!lstatSync(archive, { throwIfNoEntry: false })) return [];
  const folders = (dir, pattern) => readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && pattern.test(entry.name));
  const cards = [];
  for (const day of folders(archive, /^\d{4}-\d\d-\d\d$/)) {
    for (const slot of folders(posix.join(archive, day.name), /^\d\d-\d\d-\d\d-[a-f0-9]{12}$/)) {
      const path = `${day.name}/${slot.name}`;
      const { file } = privateFile(root, `${TELEMETRY_DIR}/${path}/card.json`);
      const stat = lstatSync(file, { throwIfNoEntry: false });
      if (!stat) continue;
      if (!stat.isFile()) throw new Error('run card must be a regular file');
      const card = readPrivateJson(file, 'run card');
      if (typeof card?.run !== 'string' || typeof card.start !== 'string' || !Number.isFinite(Date.parse(card.start))
        || !Array.isArray(card.signals) || !card.metrics || typeof card.closed !== 'boolean') throw new Error('invalid run card');
      cards.push({ ...card, path });
    }
  }
  return cards;
}

function publishIndex(root) {
  const history = buildHistory(archiveCards(root));
  const dates = new Map();
  for (const row of history.runs) {
    const date = row.card.path.split('/')[0];
    if (!dates.has(date)) dates.set(date, []);
    dates.get(date).push(row);
  }
  const ranking = (title, key) => details(title, table(['Activity', 'Runs with errors', 'Errors', 'Retries', 'Observed time (ms)', 'Timed runs'],
    history.rankings.filter((row) => row[key] != null).sort((a, b) => b[key] - a[key] || a.label.localeCompare(b.label))
      .map((row) => [row.label, row.errorRuns, row.errors, row.retries, row.durationMs, row.timedRuns])));
  const timeline = [...dates].map(([date, rows]) => details(date, tableHtml(['Run', 'Outcome', 'Wall time (ms)', 'Advisories'],
    rows.map(({ card, comparison }) => [
      `<a href="${escapeHtml(card.path)}/index.html">${escapeHtml(card.run)}</a>`,
      escapeHtml(card.closed ? (card.status ?? 'Unscored') : 'Running'),
      escapeHtml(card.wallMs), escapeHtml(flags(comparison).join('; ') || 'None'),
    ])), true)).join('\n');
  const html = page('Execution telemetry history', `
<p>${history.closed} closed runs; ${history.scored} with explicit outcomes. Pass rate:
${history.passRate == null ? 'unavailable' : `${(history.passRate * 100).toFixed(1)}% (${history.passed}/${history.scored})`}.
Median wall time: ${display(history.medianMs)} ms.</p>
<p>Rankings count recorded events; activity times may overlap. Missing coverage is not proof of successful execution.</p>
${ranking('Rank by runs with errors', 'errorRuns')}${ranking('Rank by retries', 'retries')}${ranking('Rank by observed time', 'durationMs')}
<h2>Runs by local date</h2>${timeline || '<p>No runs recorded.</p>'}`);
  return writeArtifacts(root, TELEMETRY_DIR, { 'index.html': html });
}

export function publishDashboard(root, report, options) {
  const files = publishRun(root, report, options);
  publishIndex(root);
  return files;
}

export function publishHistory(root) {
  const prior = new Map();
  for (const report of listReports(root).sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.file.localeCompare(b.file))) {
    const key = cohort(report);
    publishRun(root, report, { previous: report.endedAt && key ? prior.get(key) : null });
    if (report.endedAt && key) prior.set(key, report);
  }
  return publishIndex(root);
}
