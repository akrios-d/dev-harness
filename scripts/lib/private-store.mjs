import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export function privateFile(root, path) {
  const base = resolve(root);
  const file = resolve(base, path);
  const rel = relative(base, file);
  if (!rel.startsWith(`private${sep}`) || isAbsolute(rel) || (sep === '/' && rel.includes('\\'))) {
    throw new Error('private storage path must be inside private/');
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
  if (typeof rel !== 'string' || !rel.startsWith('private/') || rel.split('/').includes('..')) {
    throw new Error('private storage path must be inside private/');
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
