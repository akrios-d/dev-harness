import { lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, posix } from 'node:path';
import { listReports, TELEMETRY_DIR } from './execution-telemetry.mjs';
import { ensurePrivateDirectories, privateFile, readPrivateJson, writePrivateFile } from './private-store.mjs';
import { cohort, runCard } from './telemetry-insights.mjs';
import { MAX_BASELINE_BYTES, metricsZip, parseMetricsZip } from './telemetry-zip.mjs';
import { buildTaskLog, dashboardData, eventCsv, renderTaskLog, screenMetrics, serializeTaskLog } from './telemetry-task-log.mjs';
import { page } from './frontend-telemetry/dashboard-page.mjs';

const artifactDir = (report) => posix.dirname(report.file);

function archiveSlot(report) {
  const date = new Date(report.startedAt);
  const local = new Date(+date - date.getTimezoneOffset() * 60_000).toISOString();
  const hash = createHash('sha256').update(report.runId + date.toISOString()).digest('hex').slice(0, 12);
  return `${local.slice(0, 10)}/${local.slice(11, 19).replaceAll(':', '-')}-${hash}`;
}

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

export function renderComparison(comparison) {
  const findings = [...(comparison.lostPass ? ['Lost recorded PASS'] : []),
    ...comparison.rows.filter((row) => row.regressed).map((row) => row.label)];
  const note = comparison.importedBaseline ? 'Imported numeric baseline. Advisories are disabled.'
    : comparison.compatible ? 'Advisory only. Check workload and coverage.'
      : 'Runs are not in the same closed benchmark cohort. Advisories are disabled.';
  return [
    '# Run comparison', '', note, '',
    ...(findings.length ? [`Advisories: ${findings.join('; ')}.`, ''] : []),
    '| Metric | Before | After | Change | Change (%) |', '|---|---:|---:|---:|---:|',
    ...comparison.rows.map((row) => `| ${row.label} | ${row.before} | ${row.after} | ${row.delta} | ${row.percent ?? 'unavailable'} |`),
    ...(!comparison.rows.length ? ['', 'No shared measurements.'] : []), '',
  ].join('\n');
}

function taskLogFiles(report, log = buildTaskLog(report)) {
  return {
    'resume-task-log.md': renderTaskLog(log, `${artifactDir(report)}/resume-task-log.json`),
    'resume-task-log.json': serializeTaskLog(log),
  };
}

export function writeTaskLog(root, report, outDir = artifactDir(report)) {
  return writeArtifacts(root, outDir, taskLogFiles(report));
}

function publishRun(root, report, { previous = null, baseline = null } = {}) {
  const log = buildTaskLog(report);
  const data = dashboardData(report, log);
  const { activity, ...snapshot } = data;
  const card = runCard(report, data);
  const files = writeArtifacts(root, artifactDir(report), {
    ...taskLogFiles(report, log),
    'timeline.csv': eventCsv(report),
    'metrics.zip': metricsZip(card.metrics),
  });
  const observations = report.events.filter((event) => event.observationId).map((event) => JSON.stringify({
    time: event.at, event: event.kind.slice('observed-'.length), id: event.observationId, group: event.actor,
    name: event.activity, ...(event.kind === 'observed-end' ? { status: event.status, ms: event.durationMs } : {}),
  }));
  const comparison = previous ? [card, runCard(previous)]
    : baseline ? [card, { run: 'Imported baseline', metrics: baseline.metrics }] : undefined;
  return { ...files, ...writeArtifacts(root, `${TELEMETRY_DIR}/${archiveSlot(report)}`, {
    'index.html': page({ ...data, comparison, screens: screenMetrics(report), exports: `../../../run/${encodeURIComponent(report.runId)}` }),
    'summary.json': JSON.stringify({ ...snapshot, cohort: card.cohort }),
    'card.json': JSON.stringify(card),
    ...(observations.length ? { 'activity.jsonl': `${observations.join('\n')}\n` } : {}),
  }) };
}

function archiveCards(root) {
  const archive = dirname(privateFile(root, `${TELEMETRY_DIR}/index.html`).file);
  if (!lstatSync(archive, { throwIfNoEntry: false })) return [];
  const folders = (dir, pattern) => readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && pattern.test(entry.name));
  const cards = [];
  for (const day of folders(archive, /^\d{4}-\d\d-\d\d$/)) {
    for (const slot of folders(join(archive, day.name), /^\d\d-\d\d-\d\d-[a-f0-9]{12}$/)) {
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
  return cards.sort((a, b) => b.start.localeCompare(a.start) || a.path.localeCompare(b.path));
}

function publishIndex(root) {
  return writeArtifacts(root, TELEMETRY_DIR, { 'index.html': page({ runs: archiveCards(root) }) });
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
