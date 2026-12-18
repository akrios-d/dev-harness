import { closeSync, openSync, unlinkSync } from 'node:fs';
import { ensurePrivateDirectories, privateFile, writePrivateFile } from './private-store.mjs';
import { callLog, dispatchInput, inputFingerprint } from './frontend-telemetry/run-inputs.mjs';
import { compareVisualRounds } from './telemetry-visual.mjs';

const actionable = new Set(['dispatch', 'ask', 'decide']);
const workLabel = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const brief = 'Follow the current approved OpenSpec change and the project rules. Return verifiable evidence for the requested step. A task return is not an approval.\n';

export function withDispatchLock(root, dir, action) {
  const { file, relativePath } = privateFile(root, `${dir}/.dispatch.lock`);
  ensurePrivateDirectories(root, relativePath);
  const fd = openSync(file, 'wx', 0o600);
  try {
    return action(callLog(root, dir));
  } finally {
    closeSync(fd);
    unlinkSync(file);
  }
}

export function pendingAction(calls) {
  const pending = calls.findLast(({ action, repeated }) => action?.id && actionable.has(action.type) && !repeated);
  return pending && !calls.some(({ done, refused }) => done === pending.action.id && !refused) ? pending : null;
}

export function dispatchDecision(root, dir, identity, decision, calls, done, measurement, packets) {
  const { step } = decision;
  if (!workLabel.test(step ?? '')) throw new Error('invalid driver step');
  const role = decision.role === 'backend|frontend' && ['backend', 'frontend'].includes(identity.repo) ? identity.repo : decision.role;
  const type = step === 'archived' || step === 'delivery' ? 'next'
    : role === 'human' || !workLabel.test(role ?? '') ? 'ask' : 'dispatch';
  const pending = pendingAction(calls);
  if (done != null && done !== pending?.action.id) throw new Error('--done must identify the pending action');
  if (pending && !done) {
    if (measurement || packets.length) throw new Error('use --done before modifying the pending action');
    if (pending.action.step !== step || pending.action.type !== type ||
        (pending.dispatches?.length && !pending.dispatches.some((dispatch) => dispatch.role === role))) {
      throw new Error('the driver decision changed; acknowledge the previous action with --done before issuing a new action');
    }
    return { action: pending.action, dispatches: pending.dispatches, repeated: true };
  }
  if (measurement && done && !pending.visualBefore) throw new Error('pending action has no visual baseline');
  if (done && pending.visualBefore && !measurement) throw new Error('provide the visual follow-up report to close this action');
  const visualRounds = done && measurement
    ? compareVisualRounds(pending.visualBefore, measurement, pending.dispatches[0].role) : undefined;

  const id = type === 'next' ? null : `action-${calls.filter(({ action, repeated }) => action?.id && !repeated).length + 1}`;
  const action = { id, type, step, result: null };
  if (packets.length && type !== 'dispatch') throw new Error('packets can only be handed to an agent dispatch');
  if (measurement && !done && (type !== 'dispatch' || step !== 'correction')) {
    throw new Error('a visual baseline must accompany a correction dispatch');
  }
  if (type !== 'dispatch') return { action, repeated: false, visualRounds };

  const taskId = `${identity.change}:${step}`;
  const attempt = 1 + calls.filter((call) => !call.repeated && call.dispatches?.some((d) => d.taskId === taskId)).length;
  const task = `${dir}/tasks/${identity.change}.${step}.${attempt}.md`;
  const briefPath = `${dir}/briefs/${role}.md`;
  const read = [...new Set(packets)];
  const taskText = `read ${briefPath}\n${step === 'correction' ? `fix (attempt ${attempt})\n` : '\n'}# ${step}\n\nCarry out the ${step} step for \`${identity.change}\` as \`${role}\`.\n`;
  const fingerprints = [];
  const input = dispatchInput(root, dir, { file: task, chars: taskText.length, brief: brief.length, briefPath,
    briefFingerprint: inputFingerprint(brief) }, read, fingerprints);
  if (!input) throw new Error("dispatch packets must be private Markdown files under this run's packets/ or context/");
  const write = (path, content) => {
    const { file, relativePath } = privateFile(root, path);
    ensurePrivateDirectories(root, relativePath);
    writePrivateFile(file, content);
  };
  write(briefPath, brief);
  write(task, taskText);
  return { action, repeated: false, visualRounds, ...(measurement ? { visualBefore: measurement } : {}),
    dispatches: [{ taskId, role, attempt, tier: null, model: null, escalated: decision.escalate === true, task, read, input, fingerprints }] };
}
