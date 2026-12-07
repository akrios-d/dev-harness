# Pilot checklist

0. Try the sample first: `examples/README.md`.
0b. Pick the contracts mode: separate `contracts` repo (default) or backend-owned (`examples/two-repo/`; link both repos with `--contracts backend`, driver `--contracts <backend>/docs`).
1. Create `backend` (Java 21, Boot 4, Maven wrapper, Spring Modulith) and `frontend` (Angular 21) projects.
2. Link them: `node scripts/setup.mjs <path> --stack java|angular`.
3. In `contracts`: copy `functional/US-TEMPLATE.md` to `US-001.md`, fill it, then `node ../harness/scripts/next.mjs US-001 --contracts .`.
4. Follow the printed step (readiness -> model -> implement -> gates -> review -> approval -> delivery).
5. Backend: add the contracts DTO artifact, `ApplicationModules.verify()` test, spec-conformance test.
6. Frontend: add the `@team/contracts` package, run the Prism mock.
7. Run `node .harness/gates.mjs` in each project; for AC traceability add `--us <path>` via `node <harness>/gates/run.mjs --stack java --us <US.md>`.
8. With Copilot: `copilot --agent=lead` (agents in `.github/agents`). With Devin: paste `.harness/devin-start-prompt.md`.

## Validate during the pilot
- Jackson 3 serialization with richer schemas (the sample works).
- Spring Modulith 2.0.10 with Boot 4.0.5 works in the sample; re-check on upgrades.
- Devin: SKILL.md, sub-agents, MCP, Jira support.
- Copilot agent files format in your Copilot version.
