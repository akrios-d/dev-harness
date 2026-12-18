import { execFileSync } from 'node:child_process';
import { fileDigest } from '../change-guard.mjs';
import { readPrivateInput } from '../private-store.mjs';

const label = /^[A-Za-z0-9][\w.-]*$/;
const safePath = (path) => typeof path === 'string' && path.length <= 512 && /^[\w./*?+-]+$/.test(path) &&
  !path.startsWith('/') && !path.split('/').some((part) => part === '..') &&
  !/^(?:private|\.harness|\.git)(?:\/|$)/.test(path);
const glob = (pattern) => new RegExp(`^${pattern.split(/(\*\*\/|\*\*|\*|\?)/).map((part) => ({
  '**/': '(.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]',
})[part] ?? part.replace(/[.+]/g, '\\$&')).join('')}$`);

export function writeAttribution(root, tasks, baseline) {
  const byRole = new Map();
  if (!tasks.length) return byRole;
  let changed;
  try {
    const output = execFileSync('git', ['-C', root, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    changed = output.split('\0').filter(Boolean).map((line) => line.slice(3)).filter(safePath);
  } catch (error) {
    console.error(`execution-telemetry: could not enumerate files for attribution (${error.code ?? 'git status failed'})`);
  }
  for (const { taskId, name } of tasks) {
    const [id, step] = taskId.split(':');
    if (!label.test(id) || !label.test(step)) continue;
    const raw = readPrivateInput(root, `.harness/scope.d/${id}.${step}`);
    const scope = raw && JSON.parse(raw);
    const locks = byRole.get(name) ?? new Set();
    if (scope && scope.role === name && scope.id === id && scope.step === step && Array.isArray(scope.writes)) {
      for (const pattern of scope.writes) {
        if (typeof pattern === 'string' && safePath(pattern.replace(/^[!+]/, ''))) locks.add(pattern);
      }
    }
    byRole.set(name, locks);
  }
  return new Map([...byRole].map(([name, set]) => {
    const locks = [...set];
    const exclusions = locks.filter((pattern) => pattern.startsWith('!')).map((pattern) => glob(pattern.slice(1)));
    const inclusions = locks.filter((pattern) => !pattern.startsWith('!')).map((pattern) => glob(pattern.replace(/^\+/, '')));
    const written = changed?.filter((file) => !exclusions.some((pattern) => pattern.test(file)) &&
      inclusions.some((pattern) => pattern.test(file)) &&
      (!Object.hasOwn(baseline ?? {}, file) || baseline[file].content !== fileDigest(root, file))) ?? null;
    return [name, {
      source: written ? 'changed files (git status and the setup baseline) inside the locks of its tasks (.harness/scope.d)'
        : 'the locks of its tasks only (.harness/scope.d): the changed files could not be read',
      locks, written,
    }];
  }));
}
