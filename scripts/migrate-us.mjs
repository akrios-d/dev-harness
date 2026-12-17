#!/usr/bin/env node
// Migrates a run-record from a legacy US id to an OpenSpec change id. Dry-run unless --write.
// The mapping is explicit (US ids cannot be inferred); approvals are NOT carried over: the change needs fresh
// AS IS (PO/BA) and TO BE approvals, and the readiness assessment must be re-scored.
import { readFileSync, writeFileSync, copyFileSync, existsSync, lstatSync } from 'node:fs';

const USAGE = 'usage: migrate-us.mjs --record <run-record.json> --map <US-id>=<change> [--write]';
const CHANGE = /^[a-z0-9][a-z0-9-]{0,59}$/;

export function migrateRecord(record, usId, change) {
  if (!CHANGE.test(change)) throw new Error(`invalid change name: ${change}`);
  if (record.us !== usId) throw new Error(`run-record us is ${record.us ?? '(none)'}, expected ${usId}`);
  if (record.change) throw new Error('run-record already has a change');
  const next = { ...record, change };
  delete next.us;
  const dropped = [];
  for (const key of ['readinessAssessment', 'modelApproval']) if (key in next) { delete next[key]; dropped.push(key); }
  if (next.humanApprovals && 'readiness' in next.humanApprovals) { next.humanApprovals = { ...next.humanApprovals }; delete next.humanApprovals.readiness; dropped.push('humanApprovals.readiness'); }
  if ('userStoryRepository' in next) { next.changeRepository = next.userStoryRepository; delete next.userStoryRepository; }
  for (const list of ['readinessSources', 'contextSources']) {
    for (const source of next[list] ?? []) {
      const ids = source.linkedChanges ?? source.linkedUserStories;
      if (!Array.isArray(ids)) continue;
      source.linkedChanges = ids.map((id) => (id === usId ? change : id));
      delete source.linkedUserStories;
    }
  }
  return { record: next, dropped };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const get = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const path = get('--record');
  const map = get('--map');
  if (!path || !map || !map.includes('=')) { console.error(USAGE); process.exit(2); }
  const [usId, change] = map.split('=');
  try {
    if (!existsSync(path) || lstatSync(path).isSymbolicLink()) throw new Error('run-record is missing or a symlink');
    const { record, dropped } = migrateRecord(JSON.parse(readFileSync(path, 'utf8')), usId, change);
    console.log(`${usId} -> ${change}; dropped (needs re-approval/re-scoring): ${dropped.join(', ') || '(none)'}`);
    if (args.includes('--write')) {
      if (existsSync(`${path}.bak`)) throw new Error(`${path}.bak already exists; refusing to overwrite the backup`);
      copyFileSync(path, `${path}.bak`);
      writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
      console.log(`written; backup at ${path}.bak`);
    } else console.log('dry-run (pass --write to apply)');
  } catch (e) { console.error(`FAIL: ${e.message}`); process.exit(1); }
}
