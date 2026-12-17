#!/usr/bin/env node
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreReadiness } from './lib/readiness-score.mjs';
import { loadChange } from './lib/openspec.mjs';

const USAGE = `Usage:
  node scripts/readiness-score.mjs evaluate --root <repo> --record <run-record.json> --change <change-name> [--openspec <repo-relative-openspec-dir>] --assessment <answers.json> [--change-repository <repo-name>]

The repository holding the OpenSpec change (--change-repository) must be the current repo or a relative root in run-record.evidenceRoots.
Checklist answers cite source ids and anchors; this command calculates but does not approve the change.`;

function parse(argv) {
  const [command, ...args] = argv;
  const options = {};
  for (let i = 0; i < args.length; i += 1) {
    const key = args[i];
    if (!['--root', '--record', '--change', '--openspec', '--assessment', '--change-repository'].includes(key)) throw new Error(`unknown argument: ${key}`);
    const value = args[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`${key} needs a value`);
    options[key.slice(2)] = value;
    i += 1;
  }
  return { command, options };
}

function openspecRoot(root, record, path, repository) {
  const configured = repository === record.repo ? null : record.evidenceRoots?.[repository];
  if (repository !== record.repo && (!configured || typeof configured !== 'string' || isAbsolute(configured))) {
    throw new Error(`change repository ${repository} is not configured in run-record.evidenceRoots`);
  }
  if (typeof path !== 'string' || isAbsolute(path) || path.split(/[\\/]/).includes('..')) {
    throw new Error('--openspec must be a repository-relative path without traversal');
  }
  const base = configured ? resolve(root, configured) : resolve(root);
  const dir = resolve(base, path);
  const rel = relative(base, dir);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error('--openspec escapes its configured repository root');
  if (!existsSync(dir)) throw new Error(`OpenSpec directory does not exist: ${path}`);
  if (realpathSync(dir) !== dir && lstatSync(dir).isSymbolicLink()) throw new Error('refusing to follow symlinked --openspec');
  return dir;
}

function safeFile(root, path, label) {
  const file = resolve(root, path);
  const rel = relative(resolve(root), file);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`)) throw new Error(`${label} must be inside --root`);
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) throw new Error(`refusing to follow symlinked ${label}`);
  return file;
}

export function main(argv = process.argv.slice(2)) {
  try {
    const { command, options } = parse(argv);
    if (command !== 'evaluate') throw new Error(command ? `unknown command: ${command}` : 'command is required');
    const root = resolve(options.root ?? process.cwd());
    const recordFile = safeFile(root, options.record, '--record');
    const assessmentFile = safeFile(root, options.assessment, '--assessment');
    const record = JSON.parse(readFileSync(recordFile, 'utf8'));
    const changeRepository = options['change-repository'] ?? record.changeRepository ?? record.userStoryRepository ?? record.repo;
    const story = loadChange({ root: openspecRoot(root, record, options.openspec ?? 'openspec', changeRepository), change: options.change });
    const assessment = JSON.parse(readFileSync(assessmentFile, 'utf8'));
    const result = scoreReadiness({ root, record, story, changeRepository, assessment });
    record.readinessAssessment = result.score;
    const temp = `${recordFile}.${process.pid}.tmp`;
    writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    renameSync(temp, recordFile);
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  } catch (error) {
    console.error(`readiness-score: ${error.message}\n${USAGE}`);
    return 1;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
