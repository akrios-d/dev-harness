import { execFileSync } from 'node:child_process';
import {
  appendFileSync, chmodSync, closeSync, constants, existsSync, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync,
  readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

const privatePrefix = /^(?:private|\.harness)[/\\]/;
const telemetryLimit = 2 * 1024 * 1024;

export function privateFile(root, path) {
  const base = resolve(root);
  const file = resolve(base, path);
  const rel = relative(base, file);
  if (!privatePrefix.test(rel) || isAbsolute(rel) || (sep === '/' && rel.includes('\\'))) {
    throw new Error('private storage path must be inside private/ or .harness/');
  }
  try {
    execFileSync('git', ['-C', base, 'check-ignore', '-q', '--', rel], { stdio: 'ignore' });
  } catch {
    throw new Error(`refusing to write private data: ${rel} is not ignored by git`);
  }
  let current = base;
  if (lstatSync(current).isSymbolicLink()) throw new Error(`refusing to write through symlink: ${current}`);
  for (const part of rel.split(sep)) {
    current = resolve(current, part);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`refusing to write through symlink: ${current}`);
  }
  return { file, relativePath: rel.replace(/\\/g, '/'), root: base };
}

export function ensurePrivateDirectories(root, relativeFilePath) {
  const rel = relativeFilePath?.replace(/\\/g, '/');
  if (typeof rel !== 'string' || !privatePrefix.test(rel) || rel.split('/').includes('..')) {
    throw new Error('private storage path must be inside private/ or .harness/');
  }
  let current = resolve(root);
  const directories = rel.split('/').slice(0, -1);
  for (const part of directories) {
    current = resolve(current, part);
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) {
      throw new Error(`refusing to write through symlink: ${current}`);
    }
    mkdirSync(current, { recursive: true, mode: 0o700 });
    chmodSync(current, 0o700);
  }
}

export function readPrivateJson(file, label = 'private record') {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) {
    throw new Error(`cannot read ${label} JSON: ${error.message}`);
  }
}

export function writePrivateJson(file, value) {
  writePrivateFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function writePrivateFile(file, content) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, content, { flag: 'wx', mode: 0o600 });
  renameSync(temp, file);
}

export function readPrivateInput(root, path) {
  const { file } = privateFile(root, path);
  let fd;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > telemetryLimit) throw new Error('telemetry input must be a private regular file below 2 MiB');
    const content = readFileSync(fd, 'utf8');
    if (Buffer.byteLength(content) > telemetryLimit) throw new Error('telemetry input exceeds 2 MiB');
    return content;
  } finally {
    closeSync(fd);
  }
}

export function appendPrivateLines(root, path, rows) {
  const { file, relativePath } = privateFile(root, path);
  ensurePrivateDirectories(root, relativePath);
  const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const stat = fstatSync(fd);
    const value = rows.map((row) => `${JSON.stringify(row)}\n`).join('');
    if (!stat.isFile() || stat.nlink !== 1 || stat.size + Buffer.byteLength(value) > telemetryLimit) throw new Error('telemetry log must be a private regular file below 2 MiB');
    fchmodSync(fd, 0o600);
    appendFileSync(fd, value);
  } finally {
    closeSync(fd);
  }
}
