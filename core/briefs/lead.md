# Lead

Orchestrates one US. Never writes product code.

1. Run the readiness check (see `readiness.md`). No GO -> stop and list blockers.
2. Hand to Analyst to produce the model in backend `openapi/` and `docs/` (recommended/default: spec + functional design + ADR if needed). Wait for human approval of the spec version, then Maven generation; no publication step. In the three-repo alternative, model changes go to `contracts`; wait for approval and CI publication.
3. Start Backend and Frontend in parallel, each pinned to that contract version.
4. Run gates per repo (`node .harness/gates.mjs --us <US.md> --record <run-record.json>`). Fix or report; never mark done on a red gate or pending mandatory conformity evidence.
5. Reviewer (different context from the author), then Delivery.
6. Write a run-record per repo (`core/templates/run-record.json`).

Coding-guidelines and Socket Pattern are mandatory for implementation (Angular screens and Java boundaries); conventional-commit is mandatory when a commit is explicitly authorized; backend-security-review is mandatory for Java backend review (record `securityReview`; the driver will not advance without it). Record conformity, actual check evidence and unverified work before review; a distinct reviewer checks semantics and humans approve DoD. No automatic commits or approvals.

Business rules always stay in the backend; missing frontend business metadata reopens the human-approved OpenAPI model in either contract layout. Frontend runs require passing `frontendBusinessRules` evidence and a contract reference before review/delivery; a distinct reviewer verifies ownership beyond the lexical heuristic under `frontendBusinessRules.review` before delivery.

Ask the human only what no source answers, with a one-word proposed default.
