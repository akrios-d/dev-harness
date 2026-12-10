import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { ensurePrivateDirectories, privateFile, readPrivateJson, writePrivateJson } from './private-store.mjs';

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

function fileDigest(root, path) {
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

function loadRun({ root, recordPath, runId }) {
  const telemetryPath = `private/harness-telemetry/${recordPath.us}/${runId}.json`;
  const location = privateFile(root, telemetryPath);
  if (!existsSync(location.file)) throw new Error(`no telemetry run ${runId}; start it first`);
  const telemetry = readPrivateJson(location.file, 'execution telemetry');
  if (telemetry.runId !== runId || telemetry.userStory?.us !== recordPath.us || telemetry.userStory?.repo !== recordPath.repo) {
    throw new Error('telemetry run identity does not match the run-record');
  }
  return { location, telemetry };
}

export function snapshotChanges({ root = process.cwd(), record, runId }) {
  const base = resolve(root);
  const { location, telemetry } = loadRun({ root: base, recordPath: record, runId });
  if (telemetry.changeGuard?.baseline) throw new Error('change-guard baseline already exists; start a new run instead of replacing it');
  const baseline = snapshot(base);
  telemetry.changeGuard = {
    baseline,
    allowedPaths: Array.isArray(record.scope?.allowedPaths) ? record.scope.allowedPaths : [],
    status: 'watching',
  };
  telemetry.updatedAt = new Date().toISOString();
  ensurePrivateDirectories(base, location.relativePath);
  writePrivateJson(location.file, telemetry);
  return { runId, capturedAt: baseline.capturedAt, changedPaths: Object.keys(baseline.files).length, hasHead: hasCommit(base) };
}

function hasCommit(root) {
  try { return git(root, ['rev-parse', '--verify', 'HEAD^{commit}']).length > 0; } catch { return false; }
}

export function checkChanges({ root = process.cwd(), record, runId, allowPaths = [] }) {
  const base = resolve(root);
  const { location, telemetry } = loadRun({ root: base, recordPath: record, runId });
  const guard = telemetry.changeGuard;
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
  telemetry.updatedAt = new Date().toISOString();
  ensurePrivateDirectories(base, location.relativePath);
  writePrivateJson(location.file, telemetry);
  return {
    runId, status: unexpected.length ? 'paused-human-decision' : 'clear',
    reason: unexpected.length ? 'Unexpected changes are preserved; decide scope manually. Nothing was reverted.' : null,
    unexpected, baselinePaths: Object.keys(guard.baseline.files).length,
  };
}
