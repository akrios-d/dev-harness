export const MAX_CORRECTION_ATTEMPTS = 3;

export function planCorrection(recovery) {
  if (!recovery || !Array.isArray(recovery.failures)) return null;
  const open = recovery.failures.filter((failure) => failure?.status === 'open');
  if (!open.length) return null;
  const attempts = recovery.attempts;
  if (!Number.isInteger(attempts) || attempts < 0) {
    return { step: 'approval', role: 'human', status: 'blocked', reason: 'Correction attempt count is missing or invalid; failures are preserved.', failures: open };
  }
  if (attempts >= MAX_CORRECTION_ATTEMPTS) {
    return {
      step: 'approval', role: 'human', status: 'blocked',
      reason: `Correction limit (${MAX_CORRECTION_ATTEMPTS}) reached; unresolved failures are preserved for human decision.`,
      failures: open, attempts, maxAttempts: MAX_CORRECTION_ATTEMPTS,
    };
  }
  return {
    step: 'correction', role: 'agent', status: 'pending', attempt: attempts + 1,
    maxAttempts: MAX_CORRECTION_ATTEMPTS, escalate: attempts >= MAX_CORRECTION_ATTEMPTS - 1,
    failures: open,
  };
}
