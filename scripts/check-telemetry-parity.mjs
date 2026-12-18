import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildReport, recordDriverCall, recordEvent, startRun } from './lib/execution-telemetry.mjs';
import { publishDashboard } from './lib/telemetry-dashboard.mjs';

const reference = process.argv[2];
if (!reference) {
  console.error('Usage: node scripts/check-telemetry-parity.mjs <frontend-autopilot-checkout>');
  process.exit(2);
}
const module = (name) => import(pathToFileURL(resolve(reference, 'scripts/lib', `${name}.mjs`)));
const [{ buildLog, renderLog }, { snapshot }, { profile }, { summaryZip }] =
  await Promise.all(['task-log', 'dashboard', 'insights', 'summary-zip'].map(module));

const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'telemetry-parity-')));
try {
  const root = join(scratch, 'dev');
  const front = join(scratch, 'frontend');
  const runId = 'sample-run';
  const run = `.harness/run/${runId}`;
  const recordPath = 'private/sample.json';
  const at = (second) => `2026-01-01T00:00:0${second}.000Z`;
  mkdirSync(join(root, 'private'), { recursive: true });
  execFileSync('git', ['init', '-q', root]);
  writeFileSync(join(root, '.gitignore'), 'private/\n.harness/\n');
  writeFileSync(join(root, recordPath), JSON.stringify({ change: 'sample-change', repo: 'backend' }));
  const args = { root, recordPath, runId };
  const call = (second, step, role, done) => recordDriverCall({
    ...args, startedAt: at(second), at: at(second), decision: { step, role }, done,
  });
  startRun({ ...args, at: at(0) });
  const work = call(1, 'gates', 'lead');
  const retry = call(3, 'gates', 'lead', work.id);
  const wait = call(5, 'approval', 'human', retry.id);
  call(6, 'delivery', 'delivery', wait.id);
  recordEvent({ ...args, kind: 'run-end', outcome: 'PASS', at: at(7) });
  const spans = [2, 4].map((second) => ({ name: 'chat', startTime: at(second), attributes: {
    'gen_ai.agent.name': 'lead',
    'gen_ai.usage.input_tokens': second * 10,
    'gen_ai.usage.output_tokens': second,
    'gen_ai.usage.cache_read.input_tokens': 0,
    'gen_ai.usage.cache_creation.input_tokens': 0,
    'gen_ai.usage.reasoning.output_tokens': 0,
    'harness.context.tokens': second * 20,
    'harness.context.fixed_tokens': 10,
  } }));
  writeFileSync(join(root, '.harness/copilot-otel.jsonl'), spans.map((span) => JSON.stringify(span)).join('\n'));
  const outputs = publishDashboard(root, buildReport(args));

  mkdirSync(front);
  execFileSync('git', ['init', '-q', front]);
  cpSync(join(root, '.harness'), join(front, '.harness'), { recursive: true });
  // The frontend records completions in driver.log, while the backend has the same
  // completion timestamps and action IDs in loop-calls.jsonl.
  const statePath = join(front, run, 'state.json');
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  state.driver.log = [{ at: at(3), done: work.id }, { at: at(5), done: retry.id }, { at: at(6), done: wait.id }];
  writeFileSync(statePath, JSON.stringify(state));
  const log = buildLog(front, runId, { at: at(7) });
  const view = { ...snapshot(log, 'PASS'), activity: [] };
  // The reference renderer exports CSV in the browser, from these newest-first rows.
  const quote = (value) => `"${String(value ?? '').replace(/^[=+@-]/, "'$&").replaceAll('"', '""')}"`;
  const csv = ['time,kind,name,ms,status', ...view.rows.slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map(({ at, kind, name, ms, status }) => [at, kind, name, ms, status].map(quote).join(','))].join('\r\n');
  const frontendMetrics = profile(view).metrics;
  const expected = {
    'resume-task-log.json': `${JSON.stringify(log, null, 2)}\n`,
    'resume-task-log.md': renderLog(log),
    'timeline.csv': csv,
    'metrics.zip': Buffer.from(summaryZip().encode(frontendMetrics)),
  };
  for (const [name, bytes] of Object.entries(expected)) {
    const actual = readFileSync(join(root, outputs[name]));
    const normalize = (payload, dir) => Buffer.isBuffer(payload) && name.endsWith('.zip') ? payload
      : Buffer.from(String(payload).replaceAll(dir, '<project>').replace(/("generatedAt": ")[^"]+/, '$1<timestamp>'));
    const equal = normalize(actual, root).equals(normalize(bytes, front));
    console.log(`${name}: ${equal ? 'identical' : 'different'}`);
    if (name === 'metrics.zip') console.log(`  Reference measurements: ${Object.keys(summaryZip().decode(bytes)).join(', ')}`);
    if (!equal) {
      process.exitCode = 1;
      if (name.endsWith('.json')) {
        const actualLog = JSON.parse(normalize(actual, root));
        const referenceLog = JSON.parse(normalize(bytes, front));
        const sections = [...new Set([...Object.keys(actualLog), ...Object.keys(referenceLog)])];
        for (const key of sections.filter((key) => JSON.stringify(actualLog[key]) !== JSON.stringify(referenceLog[key]))) {
          const a = Array.isArray(actualLog[key]) ? actualLog[key][0] : actualLog[key];
          const b = Array.isArray(referenceLog[key]) ? referenceLog[key][0] : referenceLog[key];
          const fields = [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])];
          const different = fields.filter((field) => JSON.stringify(a?.[field]) !== JSON.stringify(b?.[field]));
          console.log(`  ${key}${different.length ? ': ' + different.join(', ') : ': order or other entries'}`);
        }
      }
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
