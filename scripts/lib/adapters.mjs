import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const where = (mode) => (mode === 'backend' ? 'the backend repo (openapi/ and docs/)' : 'the contracts repo');

const roles = (mode) => ({
  lead: 'Orchestrate one US end to end. Never write product code.',
  analyst: `Produce the model (OpenAPI, functional design, ADR) in ${where(mode)}.`,
  architect: `Write architecture documents and ADRs (Markdown + Mermaid) in ${where(mode)}.`,
  backend: 'Implement the US in the Java Modulith backend.',
  frontend: 'Implement the US in the Angular frontend with the generated client.',
  reviewer: 'Review the work read-only, from a context different from the author.',
  delivery: 'Prepare commit message, PR description and Jira update text. Never merge.',
});

const stackBrief = { java: 'backend', angular: 'frontend' };

export function copilotAgents(harness, stack, mode = 'backend') {
  const files = {};
  for (const [role, desc] of Object.entries(roles(mode))) {
    if ((role === 'backend' && stack !== 'java') || (role === 'frontend' && stack !== 'angular')) continue;
    files[`.github/agents/${role}.agent.md`] =
      `---\nname: ${role}\ndescription: ${desc}\n---\n\n` +
      `Follow ${harness}/POLICY.md and the brief at ${harness}/core/briefs/${role}.md.\n` +
      `Mandatory: read .github/skills/coding-guidelines/SKILL.md before any implementation; record assumptions, scope, AC coverage and real check evidence in the handoff/run-record.\n` +
      `When a commit is explicitly authorized, follow .github/skills/conventional-commit/SKILL.md; never commit or push automatically.\n` +
      `Check the proposed message without committing: node ${harness}/gates/conventional-commit.mjs <message-file>.\n` +
      `Business rules ALWAYS belong in the backend; frontend only presents/formats, collects input and calls the generated client. Business data, constraints, defaults and validation decisions come through the backend's human-approved OpenAPI contract in either layout.\n` +
      `OBSERVABILITY is mandatory (POLICY): run observability; record observability status/evidence/signals/privacy before review and independent .review verification before delivery. Verify live traceparent correlation, metrics and privacy; lexical success is not runtime proof. No PII/secrets/full NIF in telemetry.\n` +
      `Mandatory sensitive-integrations: generic capability ports + mock adapters only; docs/integrations.md contains capability/input/output/state. Real client integration names/hosts/paths/contracts/credentials stay only in ignored private/ and application-private.yaml with explicit private profile, never tracked/generated artifacts or reports. Run sensitive-data; record sensitiveIntegrations status/evidence before review and independent .review before delivery. Lexical success is not proof; see POLICY.\n` +
      (stack === 'angular' ? `Every Angular screen must follow .github/skills/socket-pattern/SKILL.md and ${harness}/stacks/angular/README.md; run the socket-pattern gate.\n` : '') +
      (stack === 'angular' ? `Viewmodels own UI state, never business rules. Run frontend-business-rules; record frontendBusinessRules status/evidence/contract before review and independent .review ownership evidence before delivery. The lexical heuristic is not semantic proof.\n` : '') +
      (stack === 'java' ? `Mandatory for backend review: read .github/skills/backend-security-review/SKILL.md, run it on the change, and record the report summary under securityReview in the run-record; BLOCK MERGE/FIX BEFORE MERGE verdicts stop review.\n` : '') +
      (stack === 'java' ? `Java business boundaries must follow .github/skills/socket-pattern/README-backend.md and ${harness}/stacks/java/skills/java-modulith-backend.md; run the socket-pattern-java gate.\n` : '') +
      (stack === 'java' ? `Spring configuration ALWAYS uses application.yaml and application-<profile>.yaml, never application*.properties or .yml. Run spring-config-yaml and record passing springConfigYaml status/evidence before review/delivery.\n` : '') +
      `Run \`node .harness/gates.mjs --record <run-record.json>\` before review. Do not commit, push or merge.\n`;
  }
  return files;
}

export function devinPrompt(harness, stack, mode = 'backend') {
  const backend = mode === 'backend';
  return [
    `Read ${harness}/POLICY.md and ${harness}/core/briefs/lead.md, then ${harness}/core/briefs/${stackBrief[stack]}.md.`,
    'Work on <US-id> in this repo only. Run readiness first; stop on no-go.',
    'Mandatory for implementation: read .github/skills/coding-guidelines/SKILL.md and record conformity evidence in the handoff/run-record.',
    'Mandatory when a commit is authorized: read .github/skills/conventional-commit/SKILL.md. This does not authorize commits or pushes.',
    "Business rules ALWAYS belong in the backend; frontend only presents/formats, collects input and calls the generated client. Business data, constraints, defaults and validation decisions come through the backend's human-approved OpenAPI contract in either layout.",
    'OBSERVABILITY is mandatory (POLICY): run observability; record observability status/evidence/signals/privacy before review and independent .review verification before delivery. Verify live traceparent correlation, metrics and privacy; lexical success is not runtime proof. No PII/secrets/full NIF in telemetry.',
    'Mandatory sensitive-integrations: generic capability ports + mock adapters only; docs/integrations.md contains capability/input/output/state. Real client integration names/hosts/paths/contracts/credentials stay only in ignored private/ and application-private.yaml with explicit private profile, never tracked/generated artifacts or reports. Run sensitive-data; record sensitiveIntegrations status/evidence before review and independent .review before delivery. Lexical success is not proof; see POLICY.',
    ...(stack === 'angular' ? [`Mandatory for every Angular screen: read .github/skills/socket-pattern/SKILL.md and ${harness}/stacks/angular/README.md. Run the socket-pattern gate.`] : []),
    ...(stack === 'angular' ? ['Viewmodels own UI state, never business rules. Run frontend-business-rules; record frontendBusinessRules status/evidence/contract before review and independent .review ownership evidence before delivery. The lexical heuristic is not semantic proof.'] : []),
    ...(stack === 'java' ? ['Mandatory for backend review: read .github/skills/backend-security-review/SKILL.md, run it on the change, and record the report summary under securityReview in the run-record. Verdicts BLOCK MERGE/FIX BEFORE MERGE stop review; recording evidence is not approval.'] : []),
    ...(stack === 'java' ? [`Mandatory for Java business boundaries: read .github/skills/socket-pattern/README-backend.md and ${harness}/stacks/java/skills/java-modulith-backend.md. Run the socket-pattern-java gate.`] : []),
    ...(stack === 'java' ? ['Spring configuration ALWAYS uses application.yaml and application-<profile>.yaml, never application*.properties or .yml. Run spring-config-yaml and record passing springConfigYaml status/evidence before review/delivery.'] : []),
    `Ask the driver for the next step: node ${harness}/scripts/next.mjs <US-id> --contracts ${backend ? '<backend-repo>/docs' : '<contracts-path>'}`,
    ...(backend
      ? ['Contract mode: backend-owned. OpenAPI lives in <backend-repo>/openapi; Maven (`./mvnw generate-sources`) generates the Java DTOs and the @team/contracts TypeScript package (needs node/npm; -Dcontracts.ts.skip=true skips it). Never edit generated code.']
      : ['Pin to the contract version stated in the US.']),
    'Run `node .harness/gates.mjs --record <run-record.json>` before review. Do not commit, push or merge.',
    'Write the run-record to .harness/runs/<US-id>.json and a Jira update text (level 1).',
    '',
  ].join('\n');
}

export function installSkills(harness, target, stack) {
  const names = ['coding-guidelines', 'conventional-commit', 'socket-pattern', ...(stack === 'java' ? ['backend-security-review'] : [])];
  for (const name of names) {
    const destination = join(target, '.github', 'skills', name);
    mkdirSync(destination, { recursive: true });
    cpSync(join(harness, 'skills', name), destination, { recursive: true });
  }
  return names;
}

export function writeAll(target, files) {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(target, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, content);
  }
}
