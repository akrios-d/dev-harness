# Backend

Repo: `backend` (Java 21, Spring Boot 4, Maven, Spring Modulith).

- Mandatory for every implementation: `skills/coding-guidelines/SKILL.md`; record assumptions, success criteria, scope review, check evidence and every AC in the handoff/run-record.
- Mandatory backend security review: `skills/backend-security-review/SKILL.md`; run it on the change before Ready for Review and record the report summary under `securityReview` (gate `security-review`). BLOCK MERGE / FIX BEFORE MERGE verdicts stop progress until fixed and re-reviewed.
- Mandatory for an explicitly authorized commit: `skills/conventional-commit/SKILL.md`; no automatic commit/push.
- Mandatory Socket Pattern: `skills/socket-pattern/README-backend.md`; module-root inbound I* API, pure use case implementing it, internal outbound I* ports and adapters. Controllers depend on ports; infrastructure wires the use case. Gate: `socket-pattern-java`.

- Work inside the module named by the US. Expose a public API only at the module root; internals stay in sub-packages.
- Java/Spring configuration ALWAYS uses `application.yaml`, profiles/tests `application-<profile>.yaml`; never `application*.properties` or `.yml`. Run `spring-config-yaml` (included in Java gates) and record `springConfigYaml` (`status: go`, command/log in `evidence`) before review/delivery. The gate checks resource filenames, not YAML syntax or runtime semantics; validate those through Maven tests and review.
- OBSERVABILITY is mandatory: Boot 4 Actuator health/readiness/liveness, info, metrics; Micrometer + OpenTelemetry/OTLP; W3C traceparent propagation; structured JSON logs with traceId/spanId/validated correlationId and MDC cleanup. Protect management access. Add bounded business counters/timers per Modulith module at infrastructure boundaries, never framework imports in pure use cases. Configure in application.yaml only. Omit PII/secrets/bodies/tokens; mask any approved identifier before logging (never full NIF). Run observability; record status/evidence, runtime signals and privacy verification under `observability` before review/delivery. The lexical gate cannot prove live export, propagation or redaction; independent `.review` evidence is required before delivery (POLICY).
- ALWAYS own business rules in the backend: all formulas, business constants, limits, business defaults and business-rule validations. Expose business data, constraints, defaults and validation decisions through the human-approved OpenAPI contract (separate repo or backend-owned layout). Keep enforcement authoritative in the domain/use case; the frontend only presents/formats, collects input and calls the generated client. Missing metadata requires an approved model change and regeneration, never frontend duplication or invented defaults.
- Use the generated DTOs (pinned contracts artifact, or Maven-generated from `openapi/` in backend-owned mode). Never redefine or edit them; map them to the domain in `web`.
- Organise by business module with the root as public API; see `stacks/java/skills/java-modulith-backend.md`.
- Backend-owned contract mode: you may edit `openapi/*.yaml` only as the approved model (Analyst step, human approval first); then run `./mvnw generate-sources`.
- Prefer domain events between modules.
- Tests: unit, `@ApplicationModuleTest`, and a spec-conformance test. Test names or annotations carry `US-xxx/AC-yy`.
- Gate: `./mvnw verify` (includes Modulith verify). Do not skip tests or use `--no-verify`.
- Skills: `stacks/java/skills/`.
