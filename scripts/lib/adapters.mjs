import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const where = (mode) => (mode === 'backend' ? 'the backend repo (openapi/ and docs/)' : 'the contracts repo');

const roles = (mode) => ({
  lead: 'Orchestrate one OpenSpec change end to end. Never write product code.',
  designer: 'Decompose an approved OpenSpec change and prepare an interface-change proposal for backend modeling. Never implement product code.',
  analyst: `Produce the model (OpenAPI, functional design, ADR) in ${where(mode)}.`,
  architect: `Write architecture documents and ADRs (Markdown + Mermaid) in ${where(mode)}.`,
  backend: 'Implement the OpenSpec change in the Java Modulith backend.',
  frontend: 'Implement the OpenSpec change in the Angular frontend with the generated client.',
  reviewer: 'Review the work read-only, from a context different from the author.',
  delivery: 'Prepare commit message, PR description and Jira update text. Never merge.',
});

const stackBrief = { java: 'backend', angular: 'frontend' };

function governanceProtocol(harness) {
  return [
    `Follow ${harness}/docs/governed-workflow.md for the shared governance tools.`,
    `Keep the run-record at private/harness-runs/<change>.json (Git-ignored, mode 0600). Before model or product edits, record the readiness sources and run: node ${harness}/scripts/readiness-score.mjs evaluate --root . --record <record> --change <change> --openspec openspec --assessment private/readiness/<change>.json. A score never approves a change; the AS IS baseline (openspec/baseline-approvals.json) and each TO BE requirement (changes/<change>/approvals.json) need their own human approval.`,
    `Start execution telemetry and capture the change baseline before edits: node ${harness}/scripts/execution-telemetry.mjs start --root . --record <record> --run <run-id>; node ${harness}/scripts/change-guard.mjs snapshot --root . --record <record> --run <run-id>. Use only approved, change-linked sources with task-context prepare.`,
    `Prepare approved references only: node ${harness}/scripts/task-context.mjs prepare --root . --record <record> --run <run-id>. Capture sanitized test evidence with node ${harness}/scripts/evidence.mjs capture; see the guide for evidence kinds and required fields.`,
    `Before advancing, run: node ${harness}/scripts/next.mjs <change> --openspec <openspec-dir> --contracts <contracts-path> --record <record> --run <run-id>. Stop on any blocker; never bypass human approval, current evidence or same-revision Java/TypeScript generation.`,
    'When the driver returns a dispatch, send the task and its listed input files to the named role. On return, call next again with --done <action-id>. Acknowledging a return never approves a gate or a human decision.',
    'Record Contract Flow structural gate status and execution evidence under contractFlow in the run-record. This harness convention is not a replacement architecture or human approval.',
    `Record decision/correction/intervention events without prompts and check with node ${harness}/scripts/change-guard.mjs check --root . --record <record> --run <run-id> after work. Unexpected changes pause; never revert automatically. Close and report the run; import only real usage within the closed window; absent usage is unavailable, not zero.`,
  ].join('\n');
}

export function copilotAgents(harness, stack, mode = 'backend') {
  const files = {};
  for (const [role, desc] of Object.entries(roles(mode))) {
    if ((role === 'backend' && stack !== 'java') || (role === 'frontend' && stack !== 'angular')) continue;
    files[`.github/agents/${role}.agent.md`] =
      `---\nname: ${role}\ndescription: ${desc}\n---\n\n` +
      `Follow ${harness}/POLICY.md and the brief at ${harness}/core/briefs/${role}.md.\n` +
      `${governanceProtocol(harness)}\n` +
      `Mandatory: read .github/skills/coding-guidelines/SKILL.md before any implementation; record assumptions, scope, AC coverage and real check evidence in the handoff/run-record.\n` +
      `Client rules: read the documents listed under 'Client rules' in the task-context manifest (.github/skills/client-rules/SKILL.md). They outrank generic best practices, never security, privacy or backend business-rule ownership; reviewers apply them to the diff.\n` +
      `When a commit is explicitly authorized, follow .github/skills/conventional-commit/SKILL.md; never commit or push automatically.\n` +
      `Check the proposed message without committing: node ${harness}/gates/conventional-commit.mjs <message-file>.\n` +
      `Business rules ALWAYS belong in the backend; frontend only presents/formats, collects input and calls the generated client. Business data, constraints, defaults and validation decisions come through the backend's human-approved OpenAPI contract in either layout.\n` +
      `OBSERVABILITY is mandatory (POLICY): run observability; record observability status/evidence/signals/privacy before review and independent .review verification before delivery. Verify live traceparent correlation, metrics and privacy; lexical success is not runtime proof. No PII/secrets/full NIF in telemetry.\n` +
      `Mandatory sensitive-integrations: generic capability ports + mock adapters only; docs/integrations.md contains capability/input/output/state. Real client integration names/hosts/paths/contracts/credentials stay only in ignored private/ and application-private.yaml with explicit private profile, never tracked/generated artifacts or reports. Run sensitive-data; record sensitiveIntegrations status/evidence before review and independent .review before delivery. Lexical success is not proof; see POLICY.\n` +
      (stack === 'angular' ? `Every Angular screen must follow .github/skills/contract-flow/SKILL.md and ${harness}/stacks/angular/README.md; run the contract-flow gate.\n` : '') +
      (stack === 'angular' ? `Before building a component run node ${harness}/scripts/ds-lookup.mjs (package from the ds-package decision, designSystem.package in the run-record): use what the Design System provides, reuse project pieces, build only the gap, leave design questions pending. Run visual-fidelity (layout vs approved screenshot + axe); record visualFidelity (partial only with human-accepted diffs within the limits) and independent .review before delivery.\n` : '') +
      (stack === 'angular' ? `Viewmodels own UI state, never business rules. Run frontend-business-rules; record frontendBusinessRules status/evidence/contract before review and independent .review ownership evidence before delivery. The lexical heuristic is not semantic proof.\n` : '') +
      (stack === 'java' ? `Mandatory for backend review: read .github/skills/backend-security-review/SKILL.md, run it on the change, and record the report summary under securityReview in the run-record; BLOCK MERGE/FIX BEFORE MERGE verdicts stop review.\n` : '') +
      (stack === 'java' ? `Java business boundaries must follow .github/skills/contract-flow/README-backend.md and ${harness}/stacks/java/skills/java-modulith-backend.md; run the contract-flow-java gate.\n` : '') +
      (stack === 'java' ? `Spring configuration ALWAYS uses application.yaml and application-<profile>.yaml, never application*.properties or .yml. Run spring-config-yaml and record passing springConfigYaml status/evidence before review/delivery.\n` : '') +
      `Run \`node .harness/gates.mjs --record <run-record.json>\` before review. Do not commit, push or merge.\n`;
  }
  return files;
}

export function devinPrompt(harness, stack, mode = 'backend') {
  const backend = mode === 'backend';
  return [
    `Read ${harness}/POLICY.md and ${harness}/core/briefs/lead.md, then ${harness}/core/briefs/${stackBrief[stack]}.md.`,
    governanceProtocol(harness),
    'Work on <change> in this repo only. Run readiness first; stop on no-go.',
    'Mandatory for implementation: read .github/skills/coding-guidelines/SKILL.md and record conformity evidence in the handoff/run-record.',
    'Client rules: read the documents listed under Client rules in the task-context manifest (.github/skills/client-rules/SKILL.md); they outrank generic best practices, never security, privacy or backend business-rule ownership.',
    'Mandatory when a commit is authorized: read .github/skills/conventional-commit/SKILL.md. This does not authorize commits or pushes.',
    "Business rules ALWAYS belong in the backend; frontend only presents/formats, collects input and calls the generated client. Business data, constraints, defaults and validation decisions come through the backend's human-approved OpenAPI contract in either layout.",
    'OBSERVABILITY is mandatory (POLICY): run observability; record observability status/evidence/signals/privacy before review and independent .review verification before delivery. Verify live traceparent correlation, metrics and privacy; lexical success is not runtime proof. No PII/secrets/full NIF in telemetry.',
    'Mandatory sensitive-integrations: generic capability ports + mock adapters only; docs/integrations.md contains capability/input/output/state. Real client integration names/hosts/paths/contracts/credentials stay only in ignored private/ and application-private.yaml with explicit private profile, never tracked/generated artifacts or reports. Run sensitive-data; record sensitiveIntegrations status/evidence before review and independent .review before delivery. Lexical success is not proof; see POLICY.',
    ...(stack === 'angular' ? [`Mandatory for every Angular screen: read .github/skills/contract-flow/SKILL.md and ${harness}/stacks/angular/README.md. Run the contract-flow gate.`] : []),
    ...(stack === 'angular' ? [`Before building a component run node ${harness}/scripts/ds-lookup.mjs (ds-package decision / designSystem.package); build only the gap. Run visual-fidelity (layout vs approved screenshot + axe); record visualFidelity (partial only with human-accepted diffs within limits) and independent .review before delivery.`] : []),
    ...(stack === 'angular' ? ['Viewmodels own UI state, never business rules. Run frontend-business-rules; record frontendBusinessRules status/evidence/contract before review and independent .review ownership evidence before delivery. The lexical heuristic is not semantic proof.'] : []),
    ...(stack === 'java' ? ['Mandatory for backend review: read .github/skills/backend-security-review/SKILL.md, run it on the change, and record the report summary under securityReview in the run-record. Verdicts BLOCK MERGE/FIX BEFORE MERGE stop review; recording evidence is not approval.'] : []),
    ...(stack === 'java' ? [`Mandatory for Java business boundaries: read .github/skills/contract-flow/README-backend.md and ${harness}/stacks/java/skills/java-modulith-backend.md. Run the contract-flow-java gate.`] : []),
    ...(stack === 'java' ? ['Spring configuration ALWAYS uses application.yaml and application-<profile>.yaml, never application*.properties or .yml. Run spring-config-yaml and record passing springConfigYaml status/evidence before review/delivery.'] : []),
    `Ask the driver for the next step: node ${harness}/scripts/next.mjs <change> --openspec <openspec-dir> --contracts ${backend ? '<backend-repo>/docs' : '<contracts-path>'}`,
    ...(backend
      ? ['Contract mode: backend-owned. OpenAPI lives in <backend-repo>/openapi; Maven (`./mvnw generate-sources`) generates the Java DTOs and the @team/contracts TypeScript package (needs node/npm; -Dcontracts.ts.skip=true skips it). Never edit generated code.']
      : ['Pin to the approved contract version recorded in the run-record (OpenAPI info.version).']),
    'Run `node .harness/gates.mjs --record <run-record.json>` before review. Do not commit, push or merge.',
    'Keep the run-record in Git-ignored private/harness-runs/<change>.json with mode 0600; write Jira update text (level 1) separately.',
    '',
  ].join('\n');
}

export function installSkills(harness, target, stack) {
  const names = ['coding-guidelines', 'client-rules', 'conventional-commit', 'contract-flow', ...(stack === 'java' ? ['backend-security-review'] : [])];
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
