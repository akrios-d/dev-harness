# Example (clone and try)

A tiny end-to-end sample of the flow: `US-EXAMPLE` -> contract -> backend and frontend.
**Start with [two-repo/](two-repo/README.md) (recommended/default)**: backend owns
`openapi/` and `docs/`; Maven generates Java DTOs and the TypeScript client.
The three sibling folders below are the explicit **three-repo alternative**,
not the default. The shared harness is outside the application-repo count.

Both variants implement mandatory Socket Pattern: Angular sibling contracts + component-scoped viewmodel + delegating page; Java module-root inbound port + pure use case + internal repository port + adapter. Coding-guidelines evidence is recorded separately before review (`--record`); successful build gates do not approve stories or commits.

Business rules always belong in the backend in both variants. Frontend viewmodels only handle UI state; business data/constraints/defaults/validation decisions come through the approved OpenAPI contract. Angular gates include the numeric `frontend-business-rules` heuristic. Before review, pass `--record <run-record.json>` with `frontendBusinessRules` status/evidence/contract; before delivery, a distinct reviewer records `.review` verification beyond the heuristic. Java security review and human approvals remain mandatory.

Both backends use `src/main/resources/application.yaml` (`server.port: 8089`). Configuration and profiles/tests must use `.yaml`, never `application*.properties`/`.yml`. Java gates include `spring-config-yaml`; record passing execution under `springConfigYaml` before backend review/delivery.

| Folder | What it is |
| --- | --- |
| `contracts/` | OpenAPI (`openapi/example.yaml`), the user story (`functional/US-EXAMPLE.md`), CI, DTO and TS generation. |
| `backend/` | Java 21, Spring Boot 4, Maven wrapper, Spring Modulith. Serves `GET /examples/{id}` on port 8089. Module layout: public API at the root, `web` internals. |
| `frontend/` | Angular 21, Transloco (en/pt), generated types, accessibility lint. Dev server proxies `/examples` to the backend. |

## Try the three-repo alternative

```bash
# 1. Contract: lint, generate TS types, build and install the Java DTO jar locally
cd contracts && npm install && npm run lint && npm run generate:ts && ./mvnw -B install && cd ..

# 2. Backend gate (build, tests, Modulith verify) + AC traceability
cd backend && node ../../gates/run.mjs --stack java --us ../contracts/functional/US-EXAMPLE.md && cd ..

# 3. Frontend gate (lint, tests, build, no hand-written DTOs, i18n parity) + AC traceability
cd frontend && npm install && node ../../gates/run.mjs --stack angular --us ../contracts/functional/US-EXAMPLE.md && cd ..

# 4. Run both
(cd backend && ./mvnw spring-boot:run) &
(cd frontend && npm start)

# 5. What does the driver say for this US?
node ../scripts/next.mjs US-EXAMPLE --contracts contracts
```

## Recommended two-repo sample

`two-repo/` is the same story without a contracts repo: `backend/openapi` + `backend/docs` own the contract and Maven generates the DTOs and the TypeScript package. See `two-repo/README.md`.

Link a project to the harness (Copilot agents, Devin prompt, gates launcher):
`node ../scripts/setup.mjs backend --stack java --contracts repo` (and `--contracts repo` for the alternative frontend).

Note: `node_modules`, `target` and `dist` are not committed; the first run installs them.
