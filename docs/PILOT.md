# Pilot checklist

0. Try the sample first: `examples/README.md`.
0b. Start with backend-owned contracts (recommended/default, `examples/two-repo/`). A third `contracts` repo is an alternative only; link both repos with `--contracts repo` for that layout.
1. Create `backend` (Java 21, Boot 4, Maven wrapper, Spring Modulith) and `frontend` (Angular 21) projects.
2. Link them: `node scripts/setup.mjs <path> --stack java|angular`.
3. In `backend/docs`: copy `functional/US-TEMPLATE.md` to `US-001.md`, fill it, then `node <harness>/scripts/next.mjs US-001 --contracts .`. Alternative: use the separate `contracts` root.
4. Follow the printed step (readiness -> model -> implement -> gates -> review -> approval -> delivery).
5. Backend: generate DTOs/client from approved `openapi/*.yaml` with Maven; add `ApplicationModules.verify()` and spec-conformance tests. Alternative: consume the published contracts DTO artifact.
6. Frontend: link generated `@team/contracts` from backend `target/generated-clients/typescript`; use the spec-generated mock until the backend is ready. Alternative: pin the published npm package.
7. Run `node .harness/gates.mjs` in each project; for AC traceability add `--us <path>` via `node <harness>/gates/run.mjs --stack java --us <US.md>`.
8. With Copilot: `copilot --agent=lead` (agents in `.github/agents`). With Devin: paste `.harness/devin-start-prompt.md`.
9. Verify mandatory OBSERVABILITY: private Actuator health/readiness/liveness/info/metrics, frontend -> backend W3C traceparent, JSON traceId/spanId/correlationId, per-module business metrics, OTLP collector delivery, Angular ErrorHandler/HTTP failures and CLS/INP/LCP. Inspect telemetry for PII/secrets/full NIF (omit/mask before logging); record observability execution/runtime/privacy evidence and independent reviewer verification. The lexical gate is not runtime/privacy proof.

## Validate during the pilot
- Jackson 3 serialization with richer schemas (the sample works).
- Spring Modulith 2.0.10 with Boot 4.0.5 works in the sample; re-check on upgrades.
- Devin: SKILL.md, sub-agents, MCP, Jira support.
- Copilot agent files format in your Copilot version.
