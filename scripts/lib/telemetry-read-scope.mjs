import { lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pendingAction } from './telemetry-dispatch.mjs';
import { callLog } from './frontend-telemetry/run-inputs.mjs';

const readTool = /^(?:view|read|grep|glob|rg|read_?file|list_?dir|file_?search|grep_?search)$/i;
const id = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const inside = (root, path) => {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`);
};

export function readScopeDecision(root, event, run, action) {
  if (!run || !action) return;
  if (!id.test(run) || !id.test(action)) throw new Error('invalid scoped-read run or action');
  const name = event.tool_name ?? event.toolName;
  const input = event.tool_input ?? event.toolInput ?? event.toolArgs ?? {};
  if (!readTool.test(name ?? '') && !(name === 'str_replace_editor' && input.command === 'view')) return;
  const pending = pendingAction(callLog(root, `.harness/run/${run}`));
  const deny = (message) => ({ permissionDecision: 'deny', permissionDecisionReason: message,
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: message } });
  if (action !== pending?.action.id || pending.action.type !== 'dispatch') return deny('The selected harness dispatch is not active.');
  const base = realpathSync(root);
  const cwd = resolve(base, event.cwd ?? root);
  const fields = [cwd, input.path, input.paths, input.file, input.filePath, input.file_path, input.directory,
    input.dir, input.cwd, input.search_path, ...(name?.toLowerCase() === 'glob' ? [input.pattern] : [])].flat();
  for (const field of fields) {
    if (typeof field !== 'string' || !field) continue;
    const target = resolve(cwd, field);
    if (!inside(base, target)) return deny('A scoped dispatch may read only inside the project.');
    let parent = target;
    while (!lstatSync(parent, { throwIfNoEntry: false })) parent = dirname(parent);
    try {
      if (!inside(base, realpathSync(parent))) return deny('A scoped dispatch may not follow a link outside the project.');
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ELOOP') throw error;
      return deny('A scoped dispatch may not follow an unresolved link.');
    }
  }
}
