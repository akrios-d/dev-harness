# Handoff: <change>

- From / To:
- Contract version:
- Human model approval (backend-owned contract changes): approver, status, approval evidence:
- Done:
- Pending:
- Blockers:
- Files touched:

## Mandatory skill conformity
- Coding guidelines assumptions (explicitly none if none):
- Verifiable success criteria and scope trace (including newly orphaned code cleanup):
- Every AC -> change/test or evidence-grounded no-change reason:
- Checks actually run -> command, status, evidence/log:
- Unverified work / manual checks (explicitly none if none):
- Backend security review (Java backend): scope/mode, report location, verdict, counts, findings (SEC-nn, criticality, confidence, location, introduced by change), checked/not checked, reviewer verification evidence (recorded evidence is not human approval):
- Backend-owned business rules (frontend): frontend-business-rules command, status and log; approved OpenAPI reference for business data/constraints/defaults/validation decisions; distinct reviewer evidence tracing all rules to backend ownership, including heuristic blind spots (`frontendBusinessRules` and `.review`; no not-applicable bypass; human approvals still required):
- Visual fidelity (frontend): reference screenshot, report, limits, result (go/partial), human-accepted known diffs, axe summary, distinct reviewer evidence:
- Design System lookup (frontend): package (decision), screens -> provided / project / to build / pending design decision:
- Client rules applied (documents from the task-context manifest; any not applied and why):
- Socket Pattern (Angular screens): screen -> contracts/viewmodel/component; gate evidence; non-screen components explicitly not-applicable:
- Tests: files present per screen/module (`test-presence`); `testing` command/result; happy/validation/error coverage per change.
- Seed/mock separation (Java): seed/demo data and mocks in `infrastructure/seed|mock`, profile-gated; gate `seed-mock-separation` result.
- Screen layout (Angular): one folder per screen (`<screen>/<screen>.{contracts,viewmodel,page}.ts` + `.page.html`); socket-pattern result.
- Socket Pattern (Java boundaries): module -> root inbound port/use case/internal outbound ports/adapters; framework-free domain; gate evidence:
- Spring configuration (Java): application.yaml / application-<profile>.yaml only; spring-config-yaml command, passing status/log and reviewer verification (`springConfigYaml`):
- OBSERVABILITY (both stacks): observability gate command/status/log; live health/readiness/liveness/info/metrics, OTLP export and frontend -> backend traceparent continuity; JSON traceId/spanId/correlationId with MDC cleanup; per-module bounded business metrics; frontend ErrorHandler/HTTP failure and CLS/INP/LCP evidence; privacy checks (no PII/secrets/full NIF; masking/omission before logging); private management access; unverified environments/async paths; distinct `observability.review` evidence (heuristic success is not runtime/privacy proof):
- Sensitive integrations (mandatory): sensitive-data command/status/redacted log; generic capability ports + mock adapters; docs/integrations.md capability/input/output/state only; ignored/untracked private/ and application-private.yaml, explicit private profile/no mock fallback; packages/history/binaries reviewed; optional local denylist availability (never contents); independent `sensitiveIntegrations.review` evidence. No real integration names/hosts/paths/contracts/credentials or private attachments in this handoff:
- Conventional Commit (only if authorized): proposed message, format-gate evidence, one concern; otherwise pending/not-applicable with reason:
- Reviewer conformity verdict / evidence:
- Human approval (pending until actually granted):
