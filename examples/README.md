# Example (clone and try)

A tiny end-to-end sample of the flow: change `read-example` -> contract -> backend and frontend.
**Start with [two-repo/](two-repo/README.md) (recommended/default)**: backend owns
`openapi/` and `docs/`; Maven generates Java DTOs and the TypeScript client.
The three sibling folders below are the explicit **three-repo alternative**,
not the default. The shared harness is outside the application-repo count.

Both variants implement mandatory Socket Pattern: Angular sibling contracts + component-scoped viewmodel + delegating page; Java module-root inbound port + pure use case + internal repository port + adapter. Coding-guidelines evidence is recorded separately before review (`--record`); successful build gates do not approve stories or commits.

Business rules always belong in the backend in both variants. Frontend viewmodels only handle UI state; business data/constraints/defaults/validation decisions come through the approved OpenAPI contract. Angular gates include the numeric `frontend-business-rules` heuristic. Before review, pass `--record <run-record.json>` with `frontendBusinessRules` status/evidence/contract; before delivery, a distinct reviewer records `.review` verification beyond the heuristic. Java security review and human approvals remain mandatory.

Both backends use `src/main/resources/application.yaml` (`server.port: 8089`). Configuration and profiles/tests must use `.yaml`, never `application*.properties`/`.yml`. Java gates include `spring-config-yaml`; record passing execution under `springConfigYaml` before backend review/delivery.

## Sensitive integrations (mandatory)

Both backends model the generic lookup capability through IExampleRepository
and an in-memory synthetic adapter, enabled only outside profile `private`.
`backend/docs/integrations.md` lists capability/input/output/state only.
No actual client service names, hosts/paths, upstream contracts or credentials
belong here, in generated output or in delivery evidence, even in a private fork.

Setup and the example ignore files protect `private/` and
`application-private.yaml`. Only the operator's ignored files contain actual
details; never force-add them or put them in distributable resources. An approved
private fork supplies the private adapter wiring and external
`private/application-private.yaml`, then explicitly activates:

```bash
SPRING_PROFILES_ACTIVE=private SPRING_CONFIG_ADDITIONAL_LOCATION=file:./private/ ./mvnw spring-boot:run
```

The public sample intentionally fails without private wiring/configuration:
it cannot silently fall back to the mock. Frontend never gets these details.

Run `node <harness>/gates/sensitive-data.mjs` in each repo (included in both stack
runners; standalone also works for the optional contracts repo). It scans Git
index and working/nonignored new text, rejects private tracked files and flags
internal host/network, authentication-path and credential patterns. Optional
ignored `private/denylist.txt` holds one sensitive literal per line (`#` comments),
matched case-insensitively. Never include actual terms in reports/fixtures.
Findings redact values; binary files are explicitly not checked.

Record `sensitiveIntegrations.status: go` and command/log + generic-port/mock/
private-ignore evidence before review, independent `.review` verification before
delivery. Do not copy private details into those fields. The **heuristic is not
DLP proof**: history, generated artifacts, binary content, unknown public-looking
hosts/names/schemas and encodings require manual review; CI needs a privately
supplied denylist. The standard templates start pending, not automatically
approved. See POLICY for full limits and incident handling.

## OBSERVABILITY (mandatory in both samples)

Backends include Boot 4 Actuator, Micrometer + OpenTelemetry/OTLP, structured JSON
logs with traceId/spanId/correlationId, and `example.lookups` business counters
tagged only by module/outcome. The use case stays framework-free. Management is
loopback-only on port 8090 (override `MANAGEMENT_PORT`); application port remains
8089. Health probes, info and metrics are exposed, not env/configprops/heapdump.
Do not publish this management port through an unrestricted proxy.

Angular registers a same-origin `/examples/` correlation/W3C traceparent
interceptor, centralized ErrorHandler/HTTP failure reporting, and CLS/INP/LCP
web-vitals. The console sink logs fixed error events and numeric vital name/value
only; no raw errors, URLs, element attribution or personal data. Request context
is generated per API call (existing traceparent is retained); this sample does
not export browser spans. New sample contexts request sampling (`01`); choose an
approved sampling policy for production.

Omission is the sample's privacy policy: no bodies, credentials, PII or complete
NIF in application logs/metric labels. Incoming correlation IDs must be UUIDs;
invalid values are replaced, and MDC is restored/cleared even on failure. If a
real feature needs a personal identifier in logs, obtain approval and mask it
**before** logging, e.g. NIF `******123`. Never log the full value.

Provide a local/trusted OTLP collector at `http://localhost:4318` for traces
(`/v1/traces`). Set `OTEL_METRICS_EXPORT_ENABLED=true` to export metrics too
(`/v1/metrics`); metrics remain available through Actuator with export off.
Override `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` and
`OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` per environment. Without a collector,
sampled traces will report export failures; do not treat these as healthy
production configuration. Secure collectors, retention and async propagation
need deployment-specific verification; never send telemetry to an unapproved
external service.

With one backend running (do not run both on the same ports):

```bash
curl -fsS http://127.0.0.1:8090/actuator/health/readiness
curl -fsS http://127.0.0.1:8090/actuator/health/liveness
curl -fsS http://127.0.0.1:8090/actuator/info
curl -fsS -H 'traceparent: 00-0123456789abcdef0123456789abcdef-0123456789abcdef-01' \
  -H 'X-Correlation-ID: d1daae8b-8065-411c-bcc5-aed446db886c' http://localhost:8089/examples/1
curl -fsS http://127.0.0.1:8090/actuator/metrics/example.lookups
```

Check the fixed `http_request_completed` JSON event has that traceId,
a backend spanId and the correlationId; inspect collector delivery as well.
`./mvnw verify` covers probes/management separation, propagation, module metrics,
privacy-safe logs and failure-path MDC cleanup. Angular tests cover API-only
headers, retained context, sanitized HTTP/global errors and basic vital payloads.
These are focused examples, not proof of all application privacy/security.

Both runners include `observability`; standalone:
`node <harness>/gates/observability.mjs --stack java|angular`.
Before review, fill the standard run-record and pass `--record <file>`:

```json
"observability": {
  "status": "pending",
  "evidence": "",
  "signals": "",
  "privacy": "",
  "review": { "status": "pending", "evidence": "" }
}
```

Set status to `go` only after execution; evidence references actual commands/logs,
signals references runtime checks (including trace/log/metric continuity), privacy
references payload inspection. A distinct reviewer fills `.review` before
delivery. Missing/failing evidence blocks the driver; no record means evidence
pending, not approval-ready. The **lexical heuristic** cannot prove runtime
wiring/export, log redaction or management security; see POLICY for blind spots.

| Folder | What it is |
| --- | --- |
| `contracts/` | OpenAPI (`openapi/example.yaml`), the OpenSpec change (`openspec/changes/read-example`), CI, DTO and TS generation. |
| `backend/` | Java 21, Spring Boot 4, Maven wrapper, Spring Modulith. Serves `GET /examples/{id}` on port 8089. Module layout: public API at the root, `web` internals. |
| `frontend/` | Angular 21, Transloco (en/pt), generated types, accessibility lint. Dev server proxies `/examples` to the backend. |

## Try the three-repo alternative

```bash
# 1. Contract: lint, generate TS types, build and install the Java DTO jar locally
cd contracts && npm install && npm run lint && npm run generate:ts && ./mvnw -B install && cd ..

# 2. Backend gate (build, tests, Modulith verify) + AC traceability
cd backend && node ../../gates/run.mjs --stack java --change read-example --openspec ../contracts/openspec && cd ..

# 3. Frontend gate (lint, tests, build, no hand-written DTOs, i18n parity) + AC traceability
cd frontend && npm install && node ../../gates/run.mjs --stack angular --change read-example --openspec ../contracts/openspec && cd ..

# 4. Run both
(cd backend && ./mvnw spring-boot:run) &
(cd frontend && npm start)

# 5. What does the driver say for this change?
node ../scripts/next.mjs read-example --openspec contracts/openspec --contracts contracts
```

## Recommended two-repo sample

`two-repo/` is the same story without a contracts repo: `backend/openapi` + `backend/docs` own the contract and Maven generates the DTOs and the TypeScript package. See `two-repo/README.md`.

Link a project to the harness (Copilot agents, Devin prompt, gates launcher):
`node ../scripts/setup.mjs backend --stack java --contracts repo` (and `--contracts repo` for the alternative frontend).

Note: `node_modules`, `target` and `dist` are not committed; the first run installs them.
