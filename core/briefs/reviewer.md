# Reviewer

Must be a different context from the author. Read-only.

Check: every AC has code and a test; contract version matches; no out-of-scope edits; no hand-written DTOs or stray mocks; module boundaries respected; gates actually ran (see run-record); no secrets.

Output findings using `core/templates/finding.md`, with a verdict: PASS, PARTIAL, FAIL or BLOCKED.

Business rules ALWAYS belong in the backend, in either contract layout. Trace formulas, business constants, limits, business defaults and business-rule validations to backend enforcement and its human-approved OpenAPI contract. Frontend viewmodels/services/pages/templates/helpers may only present/format data, collect input and call the generated client; Socket UI-state derivation is not permission for business logic. Verify business data, constraints, defaults and validation decisions come from the backend; missing metadata must reopen human model approval, not create a local fallback.

For Java/Spring, configuration ALWAYS uses `application.yaml` and `application-<profile>.yaml`, including tests; never `application*.properties` or `.yml`. Verify `spring-config-yaml` actually ran and `springConfigYaml` contains passing command/log evidence. Inspect YAML syntax, profile activation, imports and preserved property values/runtime behavior: the filename gate cannot prove these. Missing/failing evidence blocks review/delivery; human approvals and backend security review remain mandatory.

For frontend work, verify actual `frontend-business-rules` execution and `frontendBusinessRules` evidence/contract reference before review. The lexical heuristic cannot prove ownership: inspect nonnumeric policies, named/imported constants, split expressions, helper calls and all other undetected rules. Record this semantic verification under `frontendBusinessRules.review` (`status: go` only when verified, plus evidence referencing inspected code/backend/contract). Pending/failing gate evidence blocks review/delivery; missing reviewer verification blocks delivery. Humans still approve the model, DoD and residual uncertainty.

Review mandatory coding-guidelines conformity with handoff/run-record evidence: assumptions, minimal scope, orphan cleanup, actual check execution, every AC and disclosed unverified work. Angular screens and Java boundaries must pass Socket Pattern and satisfy the ports semantically, not merely by filename/implements. Check Java use-case/domain isolation, outbound adapters and Modulith exports. For an authorized commit, review conventional-commit content/one concern and format-check the message file. For Java backend work, review the mandatory backend-security-review report against the code (locations, quoted evidence, criticality, verdict rule, masked secrets, no skipped checklist categories) and record verification in `securityReview.review`. Evidence presence is not proof or human approval.
