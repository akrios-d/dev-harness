# Reviewer

Must be a different context from the author. Read-only.

Check: every AC has code and a test; contract version matches; no out-of-scope edits; no hand-written DTOs or stray mocks; module boundaries respected; gates actually ran (see run-record); no secrets.

Output findings using `core/templates/finding.md`, with a verdict: PASS, PARTIAL, FAIL or BLOCKED.

Review mandatory coding-guidelines conformity with handoff/run-record evidence: assumptions, minimal scope, orphan cleanup, actual check execution, every AC and disclosed unverified work. Angular screens and Java boundaries must pass Socket Pattern and satisfy the ports semantically, not merely by filename/implements. Check Java use-case/domain isolation, outbound adapters and Modulith exports. For an authorized commit, review conventional-commit content/one concern and format-check the message file. For Java backend work, review the mandatory backend-security-review report against the code (locations, quoted evidence, criticality, verdict rule, masked secrets, no skipped checklist categories) and record verification in `securityReview.review`. Evidence presence is not proof or human approval.
