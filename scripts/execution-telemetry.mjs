#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildReport, importCopilotOtel, importDevinLocal, importNormalizedUsage, latestRun, recordEvent, startRun,
} from './lib/execution-telemetry.mjs';
import { publishDashboard, publishHistory, readBaseline, renderComparison, writeTaskLog } from './lib/telemetry-dashboard.mjs';
import { compareReports } from './lib/telemetry-insights.mjs';
import { buildTaskLog, renderTaskLog } from './lib/telemetry-task-log.mjs';
import { serveDashboard } from './lib/telemetry-live.mjs';
import { serveCollector } from './lib/frontend-telemetry/devin-collector.mjs';
import { captureAgentHook } from './lib/frontend-telemetry/agent-events.mjs';

const TASK_LOG_USAGE = 'node .harness/harness.mjs task-log [--run <run-id>] [--usage <file>] [--out <dir>] [--root <dir>]';
const USAGE = `Usage:
  node scripts/execution-telemetry.mjs start --root <repo> --record <run-record.json> --run <run-id> [--benchmark <id>]
  node scripts/execution-telemetry.mjs event --root <repo> --record <run-record.json> --run <run-id> --kind <kind> --stage <id> [--activity <id>] [--gate <id>] [--agent <id>] [--status <status>] [--outcome <id>] [--cycle <n>] [--actor <id>] [--note <sanitized-summary>]
  node scripts/execution-telemetry.mjs import-copilot-otel --root <repo> --record <run-record.json> --run <run-id> --file <export.json|jsonl> [--tariff <tariff.json>]
  node scripts/execution-telemetry.mjs import-normalized --root <repo> --record <run-record.json> --run <run-id> --file <assistant-usage.json|jsonl> [--tariff <tariff.json>]
  node scripts/execution-telemetry.mjs import-devin-local --root <repo> --record <run-record.json> --run <run-id> [--tariff <tariff.json>]
  node scripts/execution-telemetry.mjs report --root <repo> --record <run-record.json> --run <run-id> [--format markdown|json]
  ${TASK_LOG_USAGE}
  node .harness/harness.mjs devin-collector --run <run-id> [--port <port>] [--root <repo>]
  node scripts/execution-telemetry.mjs dashboard --root <repo> --record <run-record.json> --run <run-id> [--against <run-id> [--against-record <run-record.json>] | --baseline <metrics.zip>]
  node scripts/execution-telemetry.mjs monitor --root <repo> --record <run-record.json> --run <run-id>
  node scripts/execution-telemetry.mjs compare --root <repo> --record <run-record.json> --run <run-id> (--against <run-id> [--against-record <run-record.json>] | --baseline <metrics.zip>) [--format markdown|json]
  node scripts/execution-telemetry.mjs history --root <repo>

Run-record: requires an OpenSpec change id (or legacy us) and repo=backend|frontend|contracts.
Required event fields: stage-start/end need --stage and --activity; stage-end, agent-end and gate-end need --outcome; agent-start/end also need --agent and --activity; gate-start/end need --gate and --activity; gate/gate-end need --status; correction needs --cycle.
Events: run-end, stage-start/end, agent-start/end, gate-start/end, decision, gate, correction, human-intervention.
Also supports paired person-start/end, dependency-start/end, tool-start/end and pipeline-start/end.
Agent-start accepts --task <screen:step> --attempt <n> [--brief-chars <n> --packet-chars <n> --task-chars <n>].
Run-end optionally records --outcome PASS|PARTIAL|FAIL|BLOCKED for advisory history, not approval.
Runs are stored under .harness/run/ and linked from the run-record.`;

const VALUE_OPTIONS = new Set([
  '--root', '--record', '--run', '--kind', '--stage', '--gate', '--agent', '--activity', '--status',
  '--outcome', '--cycle', '--actor', '--note', '--file', '--tariff', '--format', '--at',
  '--benchmark', '--against', '--against-record', '--baseline', '--usage', '--port', '--out',
  '--task', '--attempt', '--brief-chars', '--packet-chars', '--task-chars', '--action', '--exit',
]);

function parseArgs(argv) {
  const [command, ...args] = argv;
  if (command === '--help' || command === '-h') return { command, help: true, options: {} };
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (key === '--help' || key === '-h') return { command, help: true, options };
    if (!VALUE_OPTIONS.has(key)) throw new Error(`unknown argument: ${key}`);
    const value = args[index + 1];
    if (value == null || value.startsWith('--')) throw new Error(`${key} needs a value`);
    options[key.slice(2)] = value;
    index += 1;
  }
  return { command, help: false, options };
}

function required(options, key) {
  if (!options[key]) throw new Error(`--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} is required`);
  return options[key];
}

function printReport(result, format, render) {
  if (format === 'json') console.log(JSON.stringify(result, null, 2));
  else if (format === 'markdown' || !format) console.log(render(result));
  else throw new Error('--format must be markdown or json');
  return 0;
}

function comparisonInputs(common, o) {
  if ((o.baseline && o.against) || (o['against-record'] && !o.against)) {
    throw new Error('choose --against (with optional --against-record) or --baseline');
  }
  return {
    previous: o.against ? buildReport({ ...common, recordPath: o['against-record'] ?? common.recordPath, runId: o.against }) : null,
    baseline: o.baseline ? readBaseline(resolve(o.baseline)) : null,
  };
}

export async function main(argv = process.argv.slice(2)) {
  try {
    if (argv[0] === 'hook') {
      await captureAgentHook(process.cwd(), argv[1], process.stdin);
      return 0;
    }
    const parsed = parseArgs(argv);
    if (parsed.help || !parsed.command) {
      console.log(parsed.command === 'task-log' ? `Usage: ${TASK_LOG_USAGE}` : USAGE);
      return 0;
    }
    const o = parsed.options;
    const root = resolve(o.root ?? process.cwd());
    if (parsed.command === 'history') {
      console.log(JSON.stringify(publishHistory(root)));
      return 0;
    }
    if (parsed.command === 'task-log') {
      const runId = o.run ?? latestRun(root);
      const report = buildReport({ root, recordPath: o.record, runId, usageFile: o.usage && resolve(o.usage) });
      console.log(JSON.stringify(writeTaskLog(root, report, o.out)));
      return 0;
    }
    if (parsed.command === 'devin-collector') {
      const runId = required(o, 'run');
      const { file, endedAt } = buildReport({ root, runId, recordPath: o.record });
      if (endedAt) throw new Error('the collector requires an open run');
      const { url } = await serveCollector(root, file, o.port ?? '4318');
      console.log(`OTLP JSON logs at ${url}`);
      return 0;
    }
    const common = { root, recordPath: required(o, 'record'), runId: required(o, 'run') };
    let result;
    if (parsed.command === 'start') {
      result = startRun({ ...common, at: o.at, benchmark: o.benchmark });
    } else if (parsed.command === 'event') {
      result = recordEvent({ ...o, ...common });
    } else if (parsed.command === 'import-copilot-otel') {
      required(o, 'file');
      if (!existsSync(o.file)) throw new Error(`usage export does not exist: ${o.file}`);
      result = importCopilotOtel({ ...common, file: resolve(o.file), tariff: o.tariff ? resolve(o.tariff) : null, at: o.at });
    } else if (parsed.command === 'import-normalized') {
      required(o, 'file');
      if (!existsSync(o.file)) throw new Error(`normalized usage export does not exist: ${o.file}`);
      result = importNormalizedUsage({ ...common, file: resolve(o.file), tariff: o.tariff ? resolve(o.tariff) : null, at: o.at });
    } else if (parsed.command === 'import-devin-local') {
      result = importDevinLocal({ ...common, file: process.env.HARNESS_DEVIN_DB, session: process.env.HARNESS_DEVIN_SESSION,
        tariff: o.tariff ? resolve(o.tariff) : null, at: o.at });
    } else if (parsed.command === 'report') {
      const report = buildReport(common);
      return printReport(buildTaskLog(report), o.format, (log) => renderTaskLog(log, report.file.replace(/state\.json$/, 'resume-task-log.json')));
    } else if (parsed.command === 'dashboard') {
      result = publishDashboard(root, buildReport(common), comparisonInputs(common, o));
    } else if (parsed.command === 'monitor') {
      const { url } = await serveDashboard(common);
      result = { url };
    } else if (parsed.command === 'compare') {
      const { previous, baseline } = comparisonInputs(common, o);
      if (!previous && !baseline) throw new Error('compare requires --against or --baseline');
      return printReport(compareReports(previous, buildReport(common), baseline), o.format, renderComparison);
    } else {
      throw new Error(`unknown command: ${parsed.command}`);
    }
    console.log(JSON.stringify(result));
    return 0;
  } catch (error) {
    console.error(`execution-telemetry: ${error.message}\n${USAGE}`);
    return 1;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main();
