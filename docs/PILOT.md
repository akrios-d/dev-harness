# Pilot checklist

0. Try the sample first: `examples/README.md`.
0b. Start with backend-owned contracts (recommended/default, `examples/two-repo/`). A third `contracts` repo is an alternative only; link both repos with `--contracts repo` for that layout.
1. Create `backend` (Java 21, Boot 4, Maven wrapper, Spring Modulith) and `frontend` (Angular 21) projects.
2. Link them: `node scripts/setup.mjs <path> --stack java|angular`.
3. In `backend/docs`: create `openspec/specs/**` (AS IS) and have a PO/BA approve it in `openspec/baseline-approvals.json`; then write a change under `openspec/changes/<change>/` (see `examples/two-repo/backend/openspec`), get its requirements approved in `approvals.json`, and run `node <harness>/scripts/next.mjs <change> --openspec openspec --contracts .`. Alternative: use the separate `contracts` root.
4. Follow the printed step (readiness -> model -> implement -> gates -> review -> approval -> delivery).
5. Backend: generate DTOs/client from approved `openapi/*.yaml` with Maven; add `ApplicationModules.verify()` and spec-conformance tests. Alternative: consume the published contracts DTO artifact.
6. Frontend: link generated `@team/contracts` from backend `target/generated-clients/typescript`; use the spec-generated mock until the backend is ready. Alternative: pin the published npm package.
7. Run `node .harness/gates.mjs` in each project; for AC traceability add `--change <name> --openspec openspec` via `node <harness>/gates/run.mjs --stack java --change <name> --openspec openspec`.
8. With Copilot: `copilot --agent=lead` (agents in `.github/agents`). With Devin: paste `.harness/devin-start-prompt.md`.
9. Verify mandatory OBSERVABILITY: private Actuator health/readiness/liveness/info/metrics, frontend -> backend W3C traceparent, JSON traceId/spanId/correlationId, per-module business metrics, OTLP collector delivery, Angular ErrorHandler/HTTP failures and CLS/INP/LCP. Inspect telemetry for PII/secrets/full NIF (omit/mask before logging); record observability execution/runtime/privacy evidence and independent reviewer verification. The lexical gate is not runtime/privacy proof.
10. Verify mandatory sensitive-integrations: only generic capability ports/mock adapters and capability/input/output/state docs; real details only in ignored external private configuration with explicit private profile and no mock fallback. Run sensitive-data, verify ignore behavior and generated artifacts/history/binaries, record redacted evidence and independent review. Never copy real names/hosts/endpoints/upstream contracts/credentials or local denylist terms into the harness, generated output or delivery evidence.

## Validate during the pilot
- Jackson 3 serialization with richer schemas (the sample works).
- Spring Modulith 2.0.10 with Boot 4.0.5 works in the sample; re-check on upgrades.
- Devin: SKILL.md, sub-agents, MCP, Jira support.
- Copilot agent files format in your Copilot version.
