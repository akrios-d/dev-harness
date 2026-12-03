import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROLES = {
  lead: 'Orchestrate one US end to end. Never write product code.',
  analyst: 'Produce the model (OpenAPI, functional design, ADR) in the contracts repo.',
  architect: 'Write architecture documents and ADRs (Markdown + Mermaid) in the contracts repo.',
  backend: 'Implement the US in the Java Modulith backend.',
  frontend: 'Implement the US in the Angular frontend with the generated client.',
  reviewer: 'Review the work read-only, from a context different from the author.',
  delivery: 'Prepare commit message, PR description and Jira update text. Never merge.',
};

const stackBrief = { java: 'backend', angular: 'frontend' };

export function copilotAgents(harness, stack) {
  const files = {};
  for (const [role, desc] of Object.entries(ROLES)) {
    if ((role === 'backend' && stack !== 'java') || (role === 'frontend' && stack !== 'angular')) continue;
    files[`.github/agents/${role}.agent.md`] =
      `---\nname: ${role}\ndescription: ${desc}\n---\n\n` +
      `Follow ${harness}/POLICY.md and the brief at ${harness}/core/briefs/${role}.md.\n` +
      `Run \`node .harness/gates.mjs\` before reporting. Do not commit, push or merge.\n`;
  }
  return files;
}

export function devinPrompt(harness, stack) {
  return [
    `Read ${harness}/POLICY.md and ${harness}/core/briefs/lead.md, then ${harness}/core/briefs/${stackBrief[stack]}.md.`,
    'Work on <US-id> in this repo only. Run readiness first; stop on no-go.',
    `Ask the driver for the next step: node ${harness}/scripts/next.mjs <US-id> --contracts <contracts-path>`,
    'Pin to the contract version stated in the US.',
    'Run `node .harness/gates.mjs` before reporting. Do not commit, push or merge.',
    'Write the run-record to .harness/runs/<US-id>.json and a Jira update text (level 1).',
    '',
  ].join('\n');
}

export function writeAll(target, files) {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(target, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, content);
  }
}
