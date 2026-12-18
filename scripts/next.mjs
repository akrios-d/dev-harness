import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { decide } from './lib/driver.mjs';
import { observeActivity } from './lib/execution-activity.mjs';

const finish = observeActivity('driver', 'next');
process.once('exit', (code) => finish(code === 0 ? 'ok' : 'error'));

// Usage: node next.mjs <US-id> --contracts <contracts-path> [--record <run-record.json>] [--run <run-id>]
const args = process.argv.slice(2);
const us = args[0];
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const contracts = opt('--contracts');
if (!us || !contracts) { console.error('usage: next.mjs <US-id> --contracts <path> [--record <file>]'); process.exit(2); }
const installFile = resolve('.harness', 'install.json');
const install = existsSync(installFile) ? JSON.parse(readFileSync(installFile, 'utf8')) : null;
const contractsMode = opt('--contracts-mode') ?? install?.contractsMode
  ?? (existsSync(join(resolve(contracts), '..', 'openapi')) ? 'backend' : 'repo');
if (!['repo', 'backend'].includes(contractsMode)) {
  console.error('--contracts-mode must be repo or backend');
  process.exit(2);
}

const usFile = join(resolve(contracts), 'functional', `${us}.md`);
const recordFile = resolve(opt('--record') ?? join('.harness', 'runs', `${us}.json`));
const usText = existsSync(usFile) ? readFileSync(usFile, 'utf8') : '';
const runRecord = existsSync(recordFile) ? JSON.parse(readFileSync(recordFile, 'utf8')) : null;
const usRepository = contractsMode === 'backend' ? 'backend' : (runRecord?.userStoryRepository ?? 'contracts');
const usRoot = contractsMode === 'backend' ? resolve(contracts, '..') : resolve(contracts);
const usPath = relative(usRoot, usFile).replace(/\\/g, '/');

console.log(JSON.stringify(decide({
  usText, runRecord, contractsMode, root: process.cwd(), usPath, usRepository, runId: opt('--run'),
}), null, 2));
