# Policy

## Sources of truth
- The approved US and its ACs (`functional/US-xxx.md`) are the functional source.
- The hand-written OpenAPI spec is the contract source. Code conforms to the spec, never the reverse (contract-first; no OpenAPI generated from controllers, and no generated controllers unless an ADR decides it).
- Architecture decisions live in `architecture/adr/`.
- Where they live depends on the contracts mode (chosen per project, recorded by `setup.mjs --contracts`):
  - `backend` (recommended/default): two application repos, backend + frontend. The `backend` repo owns `openapi/*.yaml` (hand-written), `docs/functional/`, `docs/architecture/`. Maven (`./mvnw generate-sources`) generates the Java DTOs into `target/generated-sources` and the `@team/contracts` TypeScript package into `target/generated-clients/typescript`; the frontend consumes only that generated client. Generated code is never committed or edited.
  - `repo` (explicit alternative): three application repos. A separate `contracts` repo holds `openapi/`, `functional/`, `architecture/`; its CI publishes the Java DTO artifact and the npm package. Choose `--contracts repo` on both stacks when teams or release cadences are independent.
- The harness is shared tooling, outside the two/three application-repo count. Existing recorded contracts modes are not silently migrated.
- In both modes the contract change is approved by a human before backend and frontend start.
- The backend-owned driver requires `modelApproval` in the run-record (`status: go`, `approvedBy`, `evidence`) for a new/changed contract. A version number alone is not approval; these fields record an actual human decision, never one inferred or granted by the agent.

## Stack (pinned)
- Backend: Java 21, Spring Boot 4.0.x, Maven (wrapper), Spring Modulith. Modular monolith by default. The build is Maven only: no Gradle files or Gradle commands in any repository.
- Java/Spring configuration ALWAYS uses `application.yaml`; profiles use `application-<profile>.yaml`, including test resources. Never `application.properties`, `application-*.properties` or `.yml`. Gate `spring-config-yaml` rejects `application*.properties`/`application*.yml` anywhere under `src/main/resources` or `src/test/resources` (including modules/nested resource directories). It checks filenames, not YAML syntax, runtime imports or configuration semantics; the reviewer verifies these.
- Frontend: Angular 21 (pin the exact 21.x version in the project), generated TS client only.
- Design System: provided by the client later. Until then, neutral components, no brand tokens.

## Business rules (mandatory, both contract layouts)
- Business rules **always belong in the backend**: formulas, business constants, limits, business defaults and business-rule validations. This applies whether the approved OpenAPI lives in a separate contracts repo or in the backend repo.
- The frontend only presents/formats data, collects input and calls the generated client. Business data, constraints, defaults and validation decisions come from the backend through the human-approved OpenAPI contract; never duplicate, infer or hard-code them in viewmodels, services, pages, templates or helpers, even for an instant preview or fallback.
- Missing business metadata/decisions reopen the model step for human approval and client regeneration; they are not permission to invent frontend rules. Backend enforcement remains authoritative; binding backend-supplied constraints or displaying backend validation errors does not transfer rule ownership.
- Socket Pattern is unchanged: the frontend viewmodel owns fetching and **UI state** (loading, errors, presentation), not business derivation or policy. Moving a business rule from a template/component into a viewmodel/service does not conform.
- `frontend-business-rules` is a small lexical heuristic for suspicious numeric rules, not semantic proof. The distinct reviewer must trace all business behavior to the backend and approved contract, including nonnumeric rules and patterns the gate misses.

## Mandatory implementation and commit skills
- `skills/coding-guidelines/SKILL.md` applies to every implementation: explicit assumptions, verifiable success criteria, minimal scope, cleanup of newly orphaned code, real checks and complete AC coverage. Record conformity and unverified work in the handoff/run-record.
- `skills/socket-pattern/SKILL.md` is mandatory for every Angular screen: contracts first, viewmodel implements IModel + IView, component implements IView + IController. Data access/UI-state derivation belongs in the viewmodel, templates only bind state and invoke controller actions; business rules remain backend-only. See `stacks/angular/README.md` for file conventions and gate limits. Shared non-screen components and the application shell are explicitly not-applicable to the Socket gate, not exempt from backend business ownership.
- Java business boundaries also require Socket Pattern (`skills/socket-pattern/README-backend.md`): public module-root I* inbound port, framework-free use case/domain, internal persistence/external I* outbound ports implemented by adapters. Inbound controllers/listeners **call** the inbound port; they do not implement it. Infrastructure configuration wires the use case. Ports are mandatory at these boundaries, not per entity/helper.
- `skills/conventional-commit/SKILL.md` is mandatory **when a commit is authorized**: Conventional Commits, one concern, one commit per PR after human rebase/squash. It does not grant permission to commit/push. Validate the proposed message with `node <harness>/gates/conventional-commit.mjs <message-file>` before requesting approval.
- `skills/backend-security-review/SKILL.md` is mandatory for Java backend review: run it on the change (diff mode) or codebase (full mode) and record the report summary (scope, verdict, counts, findings, checked/not checked) under `securityReview`. The gate recomputes the skill's verdict rule; BLOCK MERGE and FIX BEFORE MERGE stop review/delivery until fixed and re-reviewed. Recorded evidence is not proof the review was performed or accurate, and is not human approval; the reviewer verifies it and humans approve DoD and any accepted risk.
- Setup delivers coding-guidelines, conventional-commit and socket-pattern to both stacks, and backend-security-review to Java. Other skills are not made mandatory by this section.

## OBSERVABILITY (mandatory, both contract layouts)
- Backend Spring Boot 4: Actuator health, readiness/liveness probes, info and metrics; Micrometer metrics and OpenTelemetry tracing/export via OTLP. Explicit W3C `traceparent` propagation frontend -> backend and instrumented outbound clients. Configure everything in `application.yaml` (profiles in `application-<profile>.yaml`), including service name, sampling and collector endpoints. Secure management access (private listener/network and/or authentication); do not expose env, configprops, heapdump or health details publicly.
- Structured JSON application logs include `traceId`, `spanId` and a validated/generated `correlationId` during requests. Accept only bounded opaque correlation IDs, return them in `X-Correlation-ID`, restore/clear MDC after requests, and propagate context across asynchronous boundaries explicitly.
- Never log PII, secrets, cookies/tokens, raw request/response bodies, sensitive URL/query values or raw frontend error payloads. Omit personal fields by default; if an approved operational need requires an identifier, mask it **before** logging (e.g. NIF `******123`, never the complete number). Use allowlisted events/fields, not regex masking as the sole defense; verify failure paths too.
- Each Modulith business module emits useful business counters/timers with bounded module/outcome tags. No user/record IDs, correlation IDs, raw paths or other high-cardinality/personal values in metric labels. Keep instrumentation in infrastructure/boundary adapters, preserving pure domain/use cases and Socket ports.
- Frontend: API-scoped interceptor supplies `X-Correlation-ID` and W3C `traceparent` (reuse active tracing context when instrumented); do not forward them to untrusted origins. Register a centralized Angular `ErrorHandler` and basic web-vitals (CLS, INP, LCP). Report only allowlisted, nonpersonal event codes and numeric metrics; no error messages/stacks, form values, URLs or element attribution. Handle HTTP failures centrally too without changing UI error behavior.
- Run `observability` on both stacks. Record `observability` with `status: go`, command/log `evidence`, runtime `signals` and `privacy` verification before review/delivery. Missing/failing/pending/not-applicable evidence blocks the driver even when readiness/DoD flags are green. A distinct reviewer records `.review` (`status: go`, evidence) before delivery. Human approvals are unchanged.
- **Heuristic limits:** the dependency-free lexical gate checks root `pom.xml` dependency declarations, conventional `src/main/resources/application.yaml` paths/values, frontend interceptor/ErrorHandler registrations and web-vitals calls. It ignores XML/TS comments and frontend test files but does not resolve Maven inheritance/profiles, YAML anchors/sequences/profile merges, TypeScript symbols or DI wiring. It cannot prove live export, sampling, trace continuity, log redaction, metric quality/cardinality, management security or actual review. Runtime tests and independent review must cover these, including configuration variants and async paths. Literal names/conventional layout may be needed; no status exemption replaces evidence.

## Internationalisation (i18n, from day one)
- Every user-facing string goes through i18n; no hard-coded text in templates or components.
- Default library: Transloco (runtime language switch, JSON files under `public/i18n/<locale>.json`). Reversible decision; record changes in an ADR.
- Source locale is English; all locales keep identical keys (gate `i18n-parity`). Dates, numbers and currency use locale-aware pipes.
- Backend returns error codes and ids, not localised text; the frontend maps them to messages.

## Authentication (when needed)
- Auth lives in the backend (BFF pattern): Spring Security OAuth2 client with a server-side session.
- The browser only holds an `HttpOnly`, `Secure`, `SameSite` session cookie; tokens never reach the frontend or localStorage.
- Frontend calls the API with `withCredentials` and CSRF protection; it never handles tokens.
- Declare the cookie security scheme in the OpenAPI spec (`apiKey` in `cookie`) so it is part of the contract.
- PKCE and client settings are configurable per environment.

## Modulith
- One top-level package per business module (not per screen); public API at the module root, internals in sub-packages grouped by responsibility only when needed (`web`, `application`, `domain`, `infrastructure`; no mandatory layers or unnecessary interfaces). See `stacks/java/skills/java-modulith-backend.md`.
- Domain code never uses generated HTTP DTOs; controllers map at the boundary. Java `public` is not Modulith API: only the module root (or a `@NamedInterface`) is visible to other modules.
- Cross-module communication through events (`@ApplicationModuleListener`) when possible.
- Extraction to a microservice requires an ADR with a real reason (scale, deploy cadence, team ownership).
- `ApplicationModules.of(App.class).verify()` must pass.

## Gates (status: pending | go | no-go | not-applicable; absence = pending)
- **DoR**: US approved, ACs testable, module identified, contract impact known; mandatory skills read and success criteria/assumptions recorded before implementation.
- **Ready for Review**: deterministic gates green (including Socket Pattern for Angular and Java), every AC mapped to a test or evidence-grounded no-change reason, coding-guidelines conformity evidence recorded, and for Java backend a non-blocking security-review evidence record. Angular also requires passing `frontend-business-rules` execution evidence and the approved contract reference under `frontendBusinessRules`; missing/failing/pending/not-applicable evidence blocks the driver before review/delivery. Run gates with `--record <run-record.json>`; without it mandatory evidence is pending, not approval-ready.
- **DoD**: review done by an executor distinct from the author, mandatory skill conformity reviewed with evidence, human approval. If delivery includes an authorized commit, its message must pass the Conventional Commits format gate; no message yet means pending, not automatic permission.
- Deterministic coding-guidelines gate checks only the evidence record's required fields and reported statuses. Review verifies real execution, simplicity, scope relevance, assumptions, all ACs and manual checks; humans approve remaining uncertainty. Scripts cannot prove behavioral conformity.
- Frontend delivery additionally requires `frontendBusinessRules.review` (`status: go`, evidence): the distinct reviewer verifies actual gate execution and backend ownership beyond the heuristic. A green lexical check or filled record is neither semantic verification nor human model/DoD approval.
- Java backend review/delivery also requires `springConfigYaml` (`status: go`, command/log in `evidence`). Missing/failing/pending/not-applicable evidence blocks the driver even with green readiness/DoD flags. The normal runner executes the filename gate and validates evidence with `--record`; without a record it reports evidence pending, not approval-ready. No configuration file is required for a module that has no configuration.
- Backend and frontend require the `observability` gate and execution/runtime/privacy evidence before review, plus independent observability review evidence before delivery. Without `--record`, the runner reports evidence pending, never approval-ready.

## Boundaries
- Deterministic (CI/scripts) vs AI-assisted vs human are kept separate. An instruction is not a check.
- Contract change after the model is approved reopens step 2 and invalidates affected work.
- No hand-written DTOs in frontend; no mocks outside the generated ones. No generated code committed under `src/` in the backend (gate `no-generated-in-src`).
- No autonomous merge, deploy or commit. PR only when authorized. Rebase + squash, one commit per PR.
- Jira: out of the core. Level 1 manual update text by default; native or scripted sync only when approved.
- No client material in this repo. English by default; another language only on request.
- Do not assume MCP or sub-agents in Devin.
