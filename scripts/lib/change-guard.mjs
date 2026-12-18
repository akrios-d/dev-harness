import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { ensurePrivateDirectories, privateFile, readPrivateJson, writePrivateJson } from './private-store.mjs';
import { loadRun } from './execution-telemetry.mjs';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const git = (root, args) => execFileSync('git', ['-C', root, ...args], { encoding: 'buffer', stdio: ['ignore', 'pipe', 'pipe'] });

function changedPaths(root) {
  let raw;
  try { raw = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']).toString('utf8'); } catch (error) {
    throw new Error(`change guard needs a readable Git worktree: ${error.message}`);
  }
  const items = raw.split('\0').filter(Boolean);
  const result = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const status = item.slice(0, 2);
    const path = item.slice(3).replace(/\\/g, '/');
    result.push({ path, status });
    if (status.includes('R') || status.includes('C')) {
      const prior = items[index + 1];
      if (prior) result.push({ path: prior.replace(/\\/g, '/'), status: 'D' });
      index += 1;
    }
  }
  return result;
}

export function fileDigest(root, path) {
  const file = resolve(root, path);
  if (!existsSync(file)) return 'deleted';
  const stat = lstatSync(file);
  if (stat.isSymbolicLink()) return `symlink:${digest(readlinkSync(file))}`;
  if (!stat.isFile()) return `non-file:${stat.mode}`;
  return digest(readFileSync(file));
}

function snapshot(root) {
  const files = {};
  for (const item of changedPaths(root)) {
    const staged = git(root, ['diff', '--cached', '--binary', '--', item.path]);
    const unstaged = git(root, ['diff', '--binary', '--', item.path]);
    files[item.path] = {
      status: item.status,
      content: fileDigest(root, item.path),
      index: digest(staged),
      worktree: digest(unstaged),
    };
  }
  return { files, capturedAt: new Date().toISOString() };
}

const allowed = (path, patterns) => patterns.some((pattern) => (
  path === pattern || path.startsWith(`${pattern.replace(/\/+$/, '')}/`)
));

export function snapshotChanges({ root = process.cwd(), record, runId }) {
  const base = resolve(root);
  const { relPath } = loadRun(base, record, runId, { matchContractVersion: false });
  const guardFile = privateFile(base, relPath.replace(/state\.json$/, 'change-guard.json'));
  if (existsSync(guardFile.file)) throw new Error('change-guard baseline already exists; start a new run instead of replacing it');
  const baseline = snapshot(base);
  const guard = {
    baseline,
    allowedPaths: Array.isArray(record.scope?.allowedPaths) ? record.scope.allowedPaths : [],
    status: 'watching',
  };
  ensurePrivateDirectories(base, guardFile.relativePath);
  writePrivateJson(guardFile.file, guard);
  return { runId, capturedAt: baseline.capturedAt, changedPaths: Object.keys(baseline.files).length, hasHead: hasCommit(base) };
}

function hasCommit(root) {
  try { return git(root, ['rev-parse', '--verify', 'HEAD^{commit}']).length > 0; } catch { return false; }
}

export function checkChanges({ root = process.cwd(), record, runId, allowPaths = [] }) {
  const base = resolve(root);
  // The guard can be active before a contract version has been selected.
  const { relPath } = loadRun(base, record, runId, { matchContractVersion: false });
  const guardFile = privateFile(base, relPath.replace(/state\.json$/, 'change-guard.json'));
  const guard = existsSync(guardFile.file) ? readPrivateJson(guardFile.file, 'change guard') : null;
  if (!guard?.baseline) return { status: 'blocked', reason: 'change-guard baseline is missing; no scope decision can be made', unexpected: [] };
  const current = snapshot(base);
  const patterns = [...(guard.allowedPaths ?? []), ...(record.scope?.allowedPaths ?? []), ...allowPaths];
  const unexpected = [];
  for (const [path, now] of Object.entries(current.files)) {
    const before = guard.baseline.files[path];
    if (JSON.stringify(before) !== JSON.stringify(now) && !allowed(path, patterns)) {
      unexpected.push({ path, status: before ? 'changed' : 'new' });
    }
  }
  for (const path of Object.keys(guard.baseline.files)) {
    if (!(path in current.files) && !allowed(path, patterns)) unexpected.push({ path, status: 'no-longer-differs-from-baseline' });
  }
  guard.lastCheckedAt = current.capturedAt;
  guard.status = unexpected.length ? 'paused-human-decision' : 'clear';
  guard.unexpected = unexpected;
  ensurePrivateDirectories(base, guardFile.relativePath);
  writePrivateJson(guardFile.file, guard);
  return {
    runId, status: unexpected.length ? 'paused-human-decision' : 'clear',
    reason: unexpected.length ? 'Unexpected changes are preserved; decide scope manually. Nothing was reverted.' : null,
    unexpected, baselinePaths: Object.keys(guard.baseline.files).length,
  };
}
