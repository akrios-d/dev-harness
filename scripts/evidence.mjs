#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, lstatSync, realpathSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evidenceArtifact } from './lib/evidence-facts.mjs';

const USAGE = `Usage:
  node scripts/evidence.mjs capture --root <repo> --record <run-record.json> --id <id> --kind <command-log|human-decision|test|contract|review> --path <artifact> --subject <file>... [--command <command> --exit-code 0] [--artifact-repository <name>] [--subject-repository <name>]

Capture stores file hashes and validated subjects; it does not run commands or grant approvals.`;
const VALUES = new Set(['--root', '--record', '--id', '--kind', '--path', '--subject', '--command', '--exit-code', '--artifact-repository', '--subject-repository']);

function argsOf(argv) {
  const [command, ...args] = argv;
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (!VALUES.has(key)) throw new Error(`unknown argument: ${key}`);
    const value = args[index + 1];
    if (value == null || value.startsWith('--')) throw new Error(`${key} needs a value`);
    const name = key.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (name === 'subject') (options.subjects ??= []).push(value);
    else options[name] = value;
    index += 1;
  }
  return { command, options };
}

function localFile(root, path) {
  const file = resolve(root, path);
  const rel = relative(resolve(root), file);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`)) throw new Error('run-record must be inside --root');
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) throw new Error('refusing to write through a symlinked run-record');
  return file;
}

export function main(argv = process.argv.slice(2)) {
  try {
    const { command, options } = argsOf(argv);
    if (command !== 'capture') throw new Error(command ? `unknown command: ${command}` : 'command is required');
    const root = resolve(options.root ?? process.cwd());
    const file = localFile(root, options.record);
    if (!existsSync(file)) throw new Error(`run-record does not exist: ${options.record}`);
    const record = JSON.parse(readFileSync(file, 'utf8'));
    const subjects = (options.subjects ?? []).map((path) => ({
      path, ...(options.subjectRepository ? { repository: options.subjectRepository } : {}),
    }));
    const artifact = evidenceArtifact({
      root, record, id: options.id, kind: options.kind, path: options.path,
      repository: options.artifactRepository ?? null,
      subjects,
      command: options.command ?? null,
      exitCode: options.exitCode == null ? null : Number(options.exitCode),
    });
    const artifacts = record.evidenceArtifacts ?? [];
    if (!Array.isArray(artifacts) || artifacts.some((item) => item.id === artifact.id)) throw new Error('evidence id already exists or evidenceArtifacts is invalid');
    record.evidenceArtifacts = [...artifacts, artifact];
    mkdirSync(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    renameSync(temp, file);
    console.log(JSON.stringify(artifact));
    return 0;
  } catch (error) {
    console.error(`evidence: ${error.message}\n${USAGE}`);
    return 1;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
