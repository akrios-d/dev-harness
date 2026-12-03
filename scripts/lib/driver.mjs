// Pure decision logic: given the US text and the run-record, say what happens next.

const field = (text, name) => {
  const m = text.match(new RegExp(`^- ${name}:\\s*\`?([^\`\\n]*)\`?\\s*$`, 'mi'));
  return m ? m[1].trim() : '';
};

export function parseUs(text) {
  const acs = [...text.matchAll(/^- (AC-\d+):\s*(\S.*)$/gm)].map((m) => ({ id: m[1], text: m[2] }));
  return {
    module: field(text, 'Module'),
    impact: field(text, 'Contract impact').toLowerCase(),
    contractVersion: field(text, 'Contract version'),
    readiness: field(text, 'Readiness').toLowerCase(),
    acs,
  };
}

export function readiness(us) {
  const blockers = [];
  if (!us.module || us.module.startsWith('<')) blockers.push('Module is not named');
  if (!['new', 'changed', 'none'].includes(us.impact)) blockers.push('Contract impact must be new, changed or none');
  if (us.readiness === 'blocked') blockers.push('Story is blocked (see Blockers section)');
  if (us.acs.length === 0) blockers.push('No acceptance criteria (AC-nn: text)');
  return { go: blockers.length === 0, blockers };
}

const isVersion = (v) => /^\d+\.\d+\.\d+$/.test(v) && v !== '0.0.0';

export function decide({ usText, runRecord }) {
  if (!usText) return { step: 'blocked', role: 'human', reason: 'US file not found in contracts/functional' };
  const us = parseUs(usText);
  const r = readiness(us);
  if (!r.go) return { step: 'readiness', role: 'lead', status: 'no-go', blockers: r.blockers };
  if (us.impact !== 'none' && !isVersion(us.contractVersion)) {
    return { step: 'model', role: 'analyst', reason: 'Contract change needs a published contract version (PR to contracts, human approval, CI publish).' };
  }
  const g = runRecord?.gates ?? {};
  if (!runRecord) return { step: 'implement', role: 'backend|frontend', contractVersion: us.contractVersion || null };
  if (g.readyForReview !== 'go') return { step: 'gates', role: 'lead', reason: 'Run gates and fix until green.' };
  if (!runRecord.reviewer) return { step: 'review', role: 'reviewer', reason: 'Use a context different from the author.' };
  if (g.dod !== 'go') return { step: 'approval', role: 'human', reason: 'DoD pending human approval.' };
  return { step: 'delivery', role: 'delivery' };
}
