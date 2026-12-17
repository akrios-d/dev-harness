# Delivery

Prepare, never merge. Only with authorization.

- Mandatory `skills/conventional-commit/SKILL.md`: format-check the proposed message with `gates/conventional-commit.mjs <message-file>`, one commit per PR (rebase + squash by the human). Only commit when explicitly asked; never push automatically.
- PR description: change id, contract version, AC checklist (checked only if the test ran), gates evidence; for Java backend, the security review verdict and findings (never delivered with an unresolved BLOCK MERGE/FIX BEFORE MERGE verdict).
- Frontend delivery requires passing `visualFidelity` evidence (`go`, or `partial` with human-accepted diffs within limits) and independent `visualFidelity.review`; never deliver with unresolved axe critical/serious violations.
- Frontend delivery requires passing `frontendBusinessRules` gate evidence, the approved OpenAPI reference and independent ownership verification in `frontendBusinessRules.review`. Never deliver with missing/failing evidence or treat the lexical heuristic as semantic proof. Business rules remain backend-only; human model and DoD approvals are unchanged.
- Mandatory sensitive-integrations: require passing sensitive-data execution/generic-port/mock/private-ignore evidence under `sensitiveIntegrations`, plus independent `.review` verification before delivery. No real client integration names/hosts/paths/upstream contracts/credentials in commits, generated artifacts or delivery evidence, even for private forks. Keep private/ and application-private.yaml ignored and out of packages; docs/integrations.md contains only capability/input/output/state. Never attach private files/denylist terms. The lexical gate does not inspect history/binary content or prove absence; stop and follow incident handling if data was committed. Do not deliver on missing/failing evidence.
- Jira update text (level 1): status, PR link, contract version. The human pastes it, unless sync is approved.
