#!/usr/bin/env node
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkChanges, snapshotChanges } from './lib/change-guard.mjs';

const USAGE = `Usage:
  node scripts/change-guard.mjs snapshot --root <repo> --record <run-record.json> --run <run-id>
  node scripts/change-guard.mjs check --root <repo> --record <run-record.json> --run <run-id> [--allow <relative-path-or-directory>...]

Unexpected changes pause for a human scope decision. The guard never reverts or deletes files.`;

function parse(argv) {
  const [command, ...args] = argv;
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (!['--root', '--record', '--run', '--allow'].includes(key)) throw new Error(`unknown argument: ${key}`);
    const value = args[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`${key} needs a value`);
    const name = key.slice(2);
    if (name === 'allow') (options.allowPaths ??= []).push(value.replace(/\\/g, '/'));
    else options[name] = value;
    index += 1;
  }
  return { command, options };
}

export function main(argv = process.argv.slice(2)) {
  try {
    const { command, options } = parse(argv);
    if (!['snapshot', 'check'].includes(command)) throw new Error(command ? `unknown command: ${command}` : 'command is required');
    const root = resolve(options.root ?? process.cwd());
    const recordFile = resolve(root, options.record);
    const rel = relative(root, recordFile);
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || (existsSync(recordFile) && lstatSync(recordFile).isSymbolicLink())) {
      throw new Error('--record must be a regular file inside --root');
    }
    if (!existsSync(recordFile)) throw new Error(`run-record does not exist: ${options.record}`);
    const record = JSON.parse(readFileSync(recordFile, 'utf8'));
    const result = command === 'snapshot'
      ? snapshotChanges({ root, record, runId: options.run })
      : checkChanges({ root, record, runId: options.run, allowPaths: options.allowPaths ?? [] });
    console.log(JSON.stringify(result, null, 2));
    return result.status === 'paused-human-decision' || result.status === 'blocked' ? 3 : 0;
  } catch (error) {
    console.error(`change-guard: ${error.message}\n${USAGE}`);
    return 1;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
