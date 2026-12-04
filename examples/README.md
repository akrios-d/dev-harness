# Example (clone and try)

A tiny end-to-end sample of the flow: `US-EXAMPLE` -> contract -> backend and frontend.

| Folder | What it is |
| --- | --- |
| `contracts/` | OpenAPI (`openapi/example.yaml`), the user story (`functional/US-EXAMPLE.md`), CI, DTO and TS generation. |
| `backend/` | Java 21, Spring Boot 4, Maven wrapper, Spring Modulith. Serves `GET /examples/{id}` on port 8089. |
| `frontend/` | Angular 21, Transloco (en/pt), generated types, accessibility lint. Dev server proxies `/examples` to the backend. |

## Try it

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

Link a project to the harness (Copilot agents, Devin prompt, gates launcher):
`node ../scripts/setup.mjs backend --stack java`.

Note: `node_modules`, `target` and `dist` are not committed; the first run installs them.
