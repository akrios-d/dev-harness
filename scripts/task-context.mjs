#!/usr/bin/env node
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareTaskContext } from './lib/task-context.mjs';

const USAGE = `Usage:
  node scripts/task-context.mjs prepare --root <repo> --record <run-record.json> --run <run-id>

The manifest includes only explicitly approved, linked source references and hashes; it never copies source content.`;

function parse(argv) {
  const [command, ...args] = argv;
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (!['--root', '--record', '--run'].includes(key)) throw new Error(`unknown argument: ${key}`);
    const value = args[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`${key} needs a value`);
    options[key.slice(2)] = value;
    index += 1;
  }
  return { command, options };
}

export function main(argv = process.argv.slice(2)) {
  try {
    const { command, options } = parse(argv);
    if (command !== 'prepare') throw new Error(command ? `unknown command: ${command}` : 'command is required');
    const root = resolve(options.root ?? process.cwd());
    const file = resolve(root, options.record);
    const rel = relative(root, file);
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`)) throw new Error('--record must be inside --root');
    if (!existsSync(file)) throw new Error(`run-record does not exist: ${options.record}`);
    if (lstatSync(file).isSymbolicLink()) throw new Error('refusing to follow symlinked run-record');
    const record = JSON.parse(readFileSync(file, 'utf8'));
    console.log(JSON.stringify(prepareTaskContext({ root, record, runId: options.run })));
    return 0;
  } catch (error) {
    console.error(`task-context: ${error.message}\n${USAGE}`);
    return 1;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
