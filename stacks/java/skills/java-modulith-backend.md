---
name: java-modulith-backend
description: Implement a change in a Spring Boot 4 / Java 21 / Maven Spring Modulith backend, organised by business module, using contract-generated DTOs.
---

# Java Modulith backend

- Java 21, Boot 4.0.x, Maven wrapper (`./mvnw`). Pin plugin versions; confirm they support Java 21.
- Spring configuration ALWAYS uses `application.yaml`, profiles/tests `application-<profile>.yaml`; never `application*.properties` or `.yml`. `spring-config-yaml` checks names recursively in `src/main/resources` and `src/test/resources`, including modules, not YAML syntax or runtime imports/behavior. Record `springConfigYaml` (`status: go`, command/log in `evidence`); missing/failing evidence blocks backend review/delivery. Verify preserved values, profile activation and imports through Maven tests and independent review. Modules without configuration need no empty file.
- Add a test: `ApplicationModules.of(Application.class).verify()`; document with `Documenter`.
- Inter-module calls through the module's public API or events (`@ApplicationModuleListener`); keep the event publication registry enabled.
- Boot 4 notes: Jackson 3 (`tools.jackson`), `@MockitoBean`, modular starters.
- Tag tests with `<capability>/<requirement>/<scenario>`. Add a spec-conformance test (validate responses against the OpenAPI spec).
- Backend-security-review (`skills/backend-security-review/SKILL.md`) is mandatory for backend review; record the report summary under `securityReview` in the run-record. Evidence is not approval.
- Coding-guidelines is mandatory for all implementation; conventional-commit is mandatory when an explicit commit is authorized. Record conformity in the handoff/run-record.

## Socket Pattern at Java business boundaries (mandatory)
- Follow `skills/socket-pattern/README-backend.md`. Root public API is an inbound I* port (`IExamples`), implemented by a pure use case (`application/FindExampleUseCase`); controllers/listeners inject and call that port.
- Persistence and external clients implement internal outbound I* ports (`application/port/IExampleRepository`). The use case depends only on those interfaces/domain types, never concrete infrastructure or generated DTOs.
- Infrastructure owns framework wiring (`@Configuration` + `@Bean`) and adapter annotations. Domain, ports and use cases have no Spring/JPA/HTTP/serialization imports.
- `public` internal ports/use cases remain Modulith-internal. Keep exported types at the module root; do not add named interfaces merely to expose implementation details.
- Interfaces are mandatory for inbound, persistence and external boundaries, not every entity/helper. A module with no external interaction does not need a fake outbound port.
- Gate `socket-pattern-java` checks `src/main/java` relative to the `@SpringBootApplication` base package: module-root public I* ports, controllers/listeners using them, application/UseCase classes implementing ports, framework/HTTP/infrastructure imports in domain/use cases/ports, infrastructure Adapter/Repository/Store/Client classes implementing outbound ports. Configuration-only modules are explicitly not-applicable.
- This is a lexical minimum, not proof: use conventional `application`, `domain`, `infrastructure`, `web` package names (optionally under `internal`), literal imports and I* port names. Complex generics, wildcard imports and unconventional package layouts need explicit review or simpler declarations. Review verifies real dependency direction/wiring and framework-free domain; Maven tests and Modulith verify remain mandatory.

## OBSERVABILITY (mandatory)
- Boot 4 dependencies: `spring-boot-starter-actuator`, `spring-boot-starter-opentelemetry` (Micrometer tracing bridge + OTLP), `micrometer-registry-otlp`. Actuator provides JVM/HTTP metrics; add domain-relevant counters/timers per Modulith module with fixed module/outcome tags at the infrastructure boundary. Do not contaminate domain/use cases with Micrometer/Spring imports.
- In `application.yaml`: service name; Actuator health/probes (readiness/liveness), info and metrics exposure; explicit W3C propagation/sampling; `management.opentelemetry.tracing.export.otlp.endpoint`, `management.otlp.metrics.export.url`; structured JSON logging (`logging.structured.format.console`). Protect management on a private listener/network or with authentication. Never expose env/configprops/heapdump or detailed public health.
- Request logs carry traceId/spanId (Micrometer MDC) and validated opaque correlationId (`X-Correlation-ID`). Reject/replace malformed or unbounded client IDs; clear/restore MDC even on exceptions. Use auto-configured outbound builders and explicit async context propagation. Prove frontend traceparent reaches the backend span, not merely that the header exists.
- Privacy by allowlist: no request bodies, tokens/cookies, sensitive URL/query values, personal fields or full NIFs. Omit personal data, or mask an explicitly approved identifier before logging (`******123`); never depend solely on downstream scrubbing. No identifiers as metric tags.
- Run `node <harness>/gates/observability.mjs --stack java` (also in normal gates). Record `observability` status/evidence/signals/privacy before review and independent `.review` evidence before delivery. The lexical gate reads root pom.xml and conventional application.yaml only; it cannot resolve inherited dependencies/profile merges or prove export, context continuity, security or redaction. Tests and review must cover these. See both backend examples; local metrics export is opt-in, not a production exemption.

## Organise by business module, not by screen or layer
- One top-level package per business capability (`orders`, `pricing`, `simulation`), named after the domain. Never one module per screen, endpoint or UI flow; a screen may call several modules.
- **Module root = public API.** Only types in the module's base package are visible to other modules: the facade/service other modules call, the public events and the small types they exchange. Everything in sub-packages is internal to the module, even if the Java class is `public`.
- **Group internals by responsibility only as they grow.** A small module can be a handful of classes at the root. When a module gets big, split sub-packages by responsibility, for example:
  - `web`: controllers, request/response mapping, HTTP error handling.
  - `application`: use-case orchestration, transactions, event publishing.
  - `domain`: entities, value objects, domain rules, pricing/calculation logic.
  - `infrastructure`: persistence, configuration properties, external clients (real adapters only).
  - `infrastructure/seed` and `infrastructure/mock` (MANDATORY when present): demo/seed data and mock adapters live here, never mixed with real adapters. Name them `Demo*`/`Mock*`/`Fake*`/`InMemory*`/`*Seed`; annotate each with an explicit `@Profile` (e.g. `!private` or `seed`) selected through `application*.yaml`, never always-on. Gate `seed-mock-separation` flags such classes elsewhere (name-based, lexical).
  Create a sub-package only when it holds real code. Do not create the four packages up front, empty layers or pass-through services. Introduce interfaces at the mandatory business boundaries above, not for every helper or entity.
- Tests per module/layer (mandatory, gate `test-presence`): `application` tests with mocked ports (`src/test/java/<module>/application`), `web` MockMvc tests, `domain` tests if the package exists, a Modulith `ApplicationModules.of(...).verify()` test and, when the backend owns the OpenAPI contract, a contract test reading `openapi/*.yaml`. Cover happy/validation/error per user story. Presence is lexical, not proof of quality.
- Keep mutable state and its locking inside one class of one module (for example a store or process aggregate); expose immutable snapshots or records at the module boundary.

## Sensitive integrations (mandatory)
- Define generic outbound capability I* ports with mock adapters and synthetic data; never import real upstream contracts or name real services/endpoints/hosts in tracked/generated code, OpenAPI or docs, including private forks. `docs/integrations.md` contains only capability/input/output/state.
- Keep actual names/hosts/paths/contracts/credentials in Git-ignored private/ files, including private/application-private.yaml. Explicitly activate profile private and use external configuration (`SPRING_CONFIG_ADDITIONAL_LOCATION=file:./private/`); do not put private resources in the distributable jar. Setup adds private/ and application-private.yaml ignores but does not create real configuration. The approved private fork supplies private wiring; mocks use `@Profile("!private")`, so absent real wiring fails startup, not a mock fallback.
- Run sensitive-data (normal Java gates too) and record `sensitiveIntegrations` status/evidence before review/delivery, plus distinct `.review` before delivery. Use ignored private/denylist.txt for known sensitive literals, never expose its contents in reports. This lexical check cannot prove safety of history, binaries, generated artifacts or unspecified names; independently inspect them.

## Domain vs generated HTTP DTOs
- The OpenAPI contract produces DTOs for the HTTP boundary only. Controllers (in `web`) map DTO to domain and back, with a small mapper. Domain and application code never import generated types.
- Never edit generated DTOs; change the contract and regenerate. Generated code lives in `target/`, not in `src/` (gate `no-generated-in-src`).
- In backend-owned contract mode, generate each module's DTOs into that module's `web` sub-package (`<module>.web.dto`) so they stay internal. In the separate contracts-repo mode DTOs come from the contracts Maven artifact; the same mapping rule applies.

## Java visibility is not Modulith visibility
- `public` is needed for any cross-package access inside the module (for example `web` using a domain type). It does not export anything: Modulith decides, and `verify()` fails on access to another module's internal package.
- To expose a sub-package deliberately, use `@NamedInterface("name")` on its `package-info.java` and depend on it explicitly (`@ApplicationModule(allowedDependencies = "other :: name")`). Prefer moving the type to the module root when it is a core part of the API.
- Make controllers, mappers and helpers package-private; make a class `public` only when another package needs it.

## Moving or splitting packages safely
- Move with the IDE or `git mv` plus package-declaration updates, then run `./mvnw verify`: `verify()` catches new illegal dependencies, and tests catch broken wiring.
- Check: component scanning still reaches the classes (everything stays under the `@SpringBootApplication` package); tests that rely on package-private access move with the class; `@NamedInterface`, `package-info.java` and `allowedDependencies` still match; the module map in the architecture docs and the Documenter output are updated; `@ApplicationModuleTest` bootstrap modes still cover the module.
- Do not widen visibility to make a move compile; fix the dependency direction instead (internals may depend on the root, never the root on internals' web layer).

## Example
`examples/backend` and `examples/two-repo/backend` show the shape: `example/IExamples` (public inbound API), `example/ExampleEntry` (domain model), `application/FindExampleUseCase`, `application/port/IExampleRepository`, `infrastructure/mock/MockExampleAdapter` + `infrastructure/seed/ExampleSeed` + configuration, `web` (controller + mapper, package-private).
