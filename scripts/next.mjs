import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { decide } from './lib/driver.mjs';
import { loadChange } from './lib/openspec.mjs';
import { observeActivity } from './lib/execution-activity.mjs';
import { recordDriverCall } from './lib/execution-telemetry.mjs';

const startedAt = new Date().toISOString();
const finish = observeActivity('driver', 'next');
process.once('exit', (code) => finish(code === 0 ? 'ok' : 'error'));

// Usage: node next.mjs <change> --openspec <openspec-dir> [--contracts <contracts-path>] [--record <run-record.json>] [--run <run-id>]
// <change> is an OpenSpec change name (openspec/changes/<change>). --contracts is only used to detect the contracts mode.
const args = process.argv.slice(2);
const change = args[0];
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const openspec = opt('--openspec');
const contracts = opt('--contracts');
if (!change || !openspec) { console.error('usage: next.mjs <change> --openspec <openspec-dir> [--contracts <path>] [--record <file>]'); process.exit(2); }
if (/^US-/.test(change)) { console.error(`${change} is a legacy user story id: migrate it first (node scripts/migrate-us.mjs), then pass the OpenSpec change name`); process.exit(2); }
const installFile = resolve('.harness', 'install.json');
const install = existsSync(installFile) ? JSON.parse(readFileSync(installFile, 'utf8')) : null;
const contractsMode = opt('--contracts-mode') ?? install?.contractsMode
  ?? (contracts && existsSync(join(resolve(contracts), '..', 'openapi')) ? 'backend' : 'repo');
if (!['repo', 'backend'].includes(contractsMode)) {
  console.error('--contracts-mode must be repo or backend');
  process.exit(2);
}

// Accept the openspec directory or the repository root that contains it.
const base = resolve(openspec);
const osRoot = existsSync(join(base, 'changes')) || existsSync(join(base, 'specs')) ? base : join(base, 'openspec');
const recordFile = resolve(opt('--record') ?? join('private', 'harness-runs', `${change}.json`));
const runRecord = existsSync(recordFile) ? JSON.parse(readFileSync(recordFile, 'utf8')) : null;
const story = loadChange({ root: osRoot, change });
const changeRepository = contractsMode === 'backend' ? 'backend' : (runRecord?.changeRepository ?? runRecord?.userStoryRepository ?? 'contracts');
if (story.status === 'active') story.path = relative(resolve(osRoot, '..'), join(osRoot, 'changes', change)).replace(/\\/g, '/');

const decision = decide({
  story, runRecord, contractsMode, root: process.cwd(), changeRepository, runId: opt('--run'),
});
const activeRun = opt('--run') ?? runRecord?.executionTelemetry?.runs?.at(-1)?.runId;
if (runRecord && activeRun) {
  try { recordDriverCall({ recordPath: recordFile, runId: activeRun, startedAt, decision }); }
  catch (error) { console.error(`execution-telemetry: ${error.message}`); }
}
console.log(JSON.stringify(decision, null, 2));
