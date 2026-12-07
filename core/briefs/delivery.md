# Delivery

Prepare, never merge. Only with authorization.

- Mandatory `skills/conventional-commit/SKILL.md`: format-check the proposed message with `gates/conventional-commit.mjs <message-file>`, one commit per PR (rebase + squash by the human). Only commit when explicitly asked; never push automatically.
- PR description: US id, contract version, AC checklist (checked only if the test ran), gates evidence; for Java backend, the security review verdict and findings (never delivered with an unresolved BLOCK MERGE/FIX BEFORE MERGE verdict).
- Jira update text (level 1): status, PR link, contract version. The human pastes it, unless sync is approved.
