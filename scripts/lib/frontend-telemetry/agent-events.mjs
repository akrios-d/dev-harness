import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { appendPrivateLines, privateFile, readPrivateInput, readPrivateJson } from '../private-store.mjs';

const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const eventFile = 'agent-events.jsonl';

export function installTelemetryHooks(root) {
  const folder = resolve(root, '.github/hooks');
  const file = resolve(folder, 'harness-telemetry.json');
  for (const path of [resolve(root, '.github'), folder]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('refusing to install telemetry hooks through a symlink');
  }
  mkdirSync(folder, { recursive: true });
  const hook = (action) => [{ type: 'command', command: `node .harness/harness.mjs hook ${action}`, cwd: '.', timeoutSec: 10 }];
  const previous = { version: 1, hooks: { subagentStart: hook('agent-start'), subagentStop: hook('agent-stop') } };
  const current = { version: 1, hooks: { preToolUse: hook('pre-read'), ...previous.hooks } };
  const render = (config) => `${JSON.stringify(config, null, 2)}\n`;
  try {
    writeFileSync(file, render(current), { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (lstatSync(file).isFile() && readFileSync(file, 'utf8') === render(previous)) writeFileSync(file, render(current));
  }
}

export async function captureAgentHook(root, kind, input) {
  if (!['agent-start', 'agent-stop', 'pre-read'].includes(kind)) throw new Error('unsupported telemetry hook');
  let json = '';
  input.setEncoding('utf8');
  for await (const chunk of input) {
    json += chunk;
    if (json.length > 128 * 1024) throw new Error('hook payload exceeds 128 KiB');
  }
  const data = JSON.parse(json);
  if (kind === 'pre-read') {
    const { readScopeDecision } = await import('../telemetry-read-scope.mjs');
    const decision = readScopeDecision(root, data, process.env.HARNESS_RUN_ID, process.env.HARNESS_TASK_ACTION);
    if (decision) console.log(JSON.stringify(decision));
    return;
  }
  const agent = data.agent_type ?? data.agentName ?? data.agent_name ?? data.agentType;
  const agentId = data.agent_id ?? data.agentId;
  const session = data.session_id ?? data.sessionId;
  if (!idPattern.test(agent ?? '') || typeof agentId !== 'string' || !agentId) return;
  const folder = resolve(root, '.harness/run');
  if (!lstatSync(folder, { throwIfNoEntry: false })) return;
  privateFile(root, '.harness/run/.check');
  const runs = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()
    && idPattern.test(entry.name) && (!process.env.HARNESS_RUN_ID || entry.name === process.env.HARNESS_RUN_ID))
    .map(({ name }) => `.harness/run/${name}`).filter((dir) => {
      const { file } = privateFile(root, `${dir}/state.json`);
      if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return false;
      const state = readPrivateJson(file, 'run state');
      return state.driver && !state.finishedAt;
    });
  if (runs.length !== 1) return;
  const value = data.timestamp;
  const time = typeof value === 'number' ? value : Date.parse(value);
  const at = Number.isFinite(time) && Math.abs(time) <= 8640000000000000 ? new Date(time).toISOString() : new Date().toISOString();
  const key = createHash('sha256').update(JSON.stringify([session ?? null, agentId])).digest('hex');
  appendPrivateLines(root, `${runs[0]}/${eventFile}`, [{ at, event: kind.slice(6), agent, key }]);
}

export function readAgentEvents(root, dir) {
  return (readPrivateInput(root, `${dir}/${eventFile}`) ?? '').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

export function hookInterval(events, agent, from, to) {
  if (!to) return null;
  const within = events.filter((event) => event.agent === agent && event.at >= from && event.at <= to);
  const starts = within.filter((event) => event.event === 'start');
  const stops = within.filter((event) => event.event === 'stop');
  if (starts.length !== 1 || stops.length !== 1 || starts[0].key !== stops[0].key) return null;
  const ms = Date.parse(stops[0].at) - Date.parse(starts[0].at);
  return ms >= 0 ? { at: starts[0].at, ms } : null;
}
