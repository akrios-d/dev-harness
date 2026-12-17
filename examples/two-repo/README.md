# Two-repo example (backend-owned contract)

Recommended/default architecture: only backend and frontend application repos.
Same `read-example` OpenSpec change flow as the three-repo alternative in `../`, without a contracts repo. Contract-first: `backend/openapi/example.yaml` is hand-written; nothing is generated from controllers. The harness is shared tooling, not a third application repo.

Socket Pattern is mandatory on both stacks: Java root `IExamples`, pure use case and internal repository port/adapter; Angular contracts, component-scoped viewmodel and delegating page. Coding-guidelines/authorized Conventional Commits evidence follows the same policy as the three-repo variant.

Business rules always remain in the backend, not Angular viewmodels/services/templates. Business data/constraints/defaults/validation decisions come through the approved OpenAPI contract. Angular gates include `frontend-business-rules`; record passing execution evidence and the approved contract under `frontendBusinessRules` with `--record <run-record.json>` before review, plus independent `.review` ownership evidence before delivery. The heuristic is not semantic proof; Java security review and human approvals are unchanged.

OBSERVABILITY is mandatory: Boot 4 Actuator health/readiness/liveness/info/metrics,
Micrometer + OpenTelemetry/OTLP, JSON traceId/spanId/correlationId logs and bounded
per-module business metrics; Angular API correlation/traceparent interceptor,
centralized ErrorHandler and CLS/INP/LCP. No PII/secrets/full NIF in logs (omit,
or mask before logging where explicitly approved). Configuration is in
application.yaml; management is loopback-only on 8090, application remains 8089.
See [shared observability setup, smoke checks and limits](../README.md#observability-mandatory-in-both-samples)
for collector configuration, sample privacy behavior and production duties.
Record `observability` status/evidence/signals/privacy before review and
independent `.review` evidence before delivery; missing/failing evidence blocks
the driver. The lexical gate is not proof of live propagation/export or privacy.

Sensitive-integrations is mandatory too: generic capability ports + mock
adapters, capability/input/output/state-only `backend/docs/integrations.md`,
no real integration names/hosts/paths/upstream contracts/credentials in tracked
or generated material (including private forks). The operator keeps real details
only in ignored private/ and external application-private.yaml, with explicit
profile private; mocks are disabled then and absent private wiring fails startup.
Both gates include sensitive-data; record `sensitiveIntegrations` status/evidence
before review and independent `.review` before delivery. See the [shared private
configuration instructions and heuristic limits](../README.md#sensitive-integrations-mandatory).

| Folder | What it is |
| --- | --- |
| `backend/openapi/` | Hand-written OpenAPI, one file per Modulith module. |
| `backend/openspec/` | OpenSpec change `read-example` (TO BE delta, unapproved: a human must approve it in `approvals.json`). |
| `backend/docs/` | `architecture/` (overview, module map, ADRs). |
| `backend/contracts-ts/` | Build helper run by Maven: openapi-typescript -> `@team/contracts` package. |
| `backend/` (rest) | Java 21, Boot 4, Modulith. DTOs are generated into `example.web.dto` (target/). |
| `frontend/` | Angular 21 + Transloco. `@team/contracts` is `file:../backend/target/generated-clients/typescript`. |

## Commands

```bash
# Backend: generate (DTOs + TS package), build, test, Modulith verify
cd backend && ./mvnw -B verify            # Java-only: ./mvnw -B verify -Dcontracts.ts.skip=true
# Frontend: generate through the backend Maven build, link, test
cd ../frontend && npm run generate:contracts && npm install && npm test -- --watch=false
# Full gates, sequentially (frontend generation also runs backend Maven):
(cd ../backend && node ../../../gates/run.mjs --stack java --change read-example --openspec openspec)
node ../../../gates/run.mjs --stack angular --change read-example --openspec ../backend/openspec

# Harness (run from each repo; link once with --contracts backend)
node ../../../scripts/setup.mjs ../backend --stack java --contracts backend
node ../../../scripts/setup.mjs . --stack angular --contracts backend
node ../../../scripts/next.mjs read-example --openspec ../backend/openspec --contracts ../backend/docs
```

## Notes
- Node/npm are required for the TypeScript package. `mvn clean` removes it; run `npm run generate:contracts && npm install` in the frontend again (the gate says so).
- Spring configuration uses `src/main/resources/application.yaml`, preserving port 8089; profiles/tests use `application-<profile>.yaml`, never `application*.properties`/`.yml`. Run `spring-config-yaml` and record passing `springConfigYaml` evidence before backend review/delivery.
- Spec changes are approved by a human first, then `./mvnw generate-sources`. Breaking-change and lint checks run in `backend/.github/workflows/ci.yml`.
- Generated code is never committed (`target/`), and the `no-generated-in-src` gate enforces it for Java.
