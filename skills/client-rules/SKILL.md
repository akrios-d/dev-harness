---
name: client-rules
description: The client's own best-practice documents and how they rank against generic conventions. Use whenever you write code (screen, service, client, API) or review a diff, so the client's naming, structure and style rules are applied even when the generic guidelines say otherwise.
---

# Client rules

`references/` (installed at `.github/skills/client-rules/references/`) is the single place for the client's best practices: one Markdown file per document with front matter (`title`, `applies-to`, `source`, `date`). `scripts/task-context.mjs` lists the documents that apply to the task's repo role (path, title, hash); read each one before writing code. The reviewer applies the same documents (`applies-to` containing `reviewer` or `all`) to the diff.

## Precedence
1. Security, privacy and sensitive-data rules (POLICY, `security-guidelines`, `sensitive-data`, no PII in telemetry), backend ownership of business rules and the human-approved contract: always win. A client rule can never relax them.
2. Client rules win over generic best practices: `coding-guidelines` style choices, `angular-ui-rules`, stack skills and other conventions.
3. Everything else (generic best practices).

A client rule that conflicts with level 1 is not applied: raise it as a question to a human through the lead, with the rule and the conflicting policy. Do not silently pick a side, and record the decision in the handoff.

## Using it
- Record in the handoff/run-record which client documents were applied, and which were not and why.
- Never copy client document content into briefs, tests or fixtures committed to the harness; examples use fictitious names.
- No documents in `references/` (only `README.md`): no client rules exist; there is nothing to check.
