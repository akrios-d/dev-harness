# Policy

## Sources of truth
- The approved US and its ACs (`contracts/functional/US-xxx.md`) are the functional source.
- The OpenAPI spec in `contracts` is the contract source. Code conforms to the spec, never the reverse.
- Architecture decisions live in `contracts/architecture/adr/`.

## Stack (pinned)
- Backend: Java 21, Spring Boot 4.0.x, Maven (wrapper), Spring Modulith. Modular monolith by default. The build is Maven only: no Gradle files or Gradle commands in any repository.
- Frontend: Angular 21 (pin the exact 21.x version in the project), generated TS client only.
- Design System: provided by the client later. Until then, neutral components, no brand tokens.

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
- One top-level package per module; public API at the module root, internals in sub-packages.
- Cross-module communication through events (`@ApplicationModuleListener`) when possible.
- Extraction to a microservice requires an ADR with a real reason (scale, deploy cadence, team ownership).
- `ApplicationModules.of(App.class).verify()` must pass.

## Gates (status: pending | go | no-go | not-applicable; absence = pending)
- **DoR**: US approved, ACs testable, module identified, contract impact known.
- **Ready for Review**: deterministic gates green, every AC mapped to a test.
- **DoD**: review done by an executor distinct from the author, human approval.

## Boundaries
- Deterministic (CI/scripts) vs AI-assisted vs human are kept separate. An instruction is not a check.
- Contract change after the model is approved reopens step 2 and invalidates affected work.
- No hand-written DTOs in frontend; no mocks outside the generated ones.
- No autonomous merge, deploy or commit. PR only when authorized. Rebase + squash, one commit per PR.
- Jira: out of the core. Level 1 manual update text by default; native or scripted sync only when approved.
- No client material in this repo. English by default; another language only on request.
- Do not assume MCP or sub-agents in Devin.
