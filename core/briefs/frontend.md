# Frontend

Repo: `frontend` (Angular 21, pinned).

- Mandatory for every implementation: `skills/coding-guidelines/SKILL.md`; record assumptions, success criteria, scope review, check evidence and every AC in the handoff/run-record.
- Mandatory for an explicitly authorized commit: `skills/conventional-commit/SKILL.md`; no automatic commit/push.
- Folder per screen is mandatory: `<screen>/<screen>.{contracts,viewmodel,page}.ts` + `.page.html`; flat layout fails `socket-pattern`. Lint must be 0 warnings; `@angular-eslint/use-lifecycle-interface` is on (implement OnInit etc.).
- Tests are mandatory per screen, inside its folder: `<screen>.viewmodel.spec.ts` and `<screen>.page.spec.ts`, covering happy/validation/error per user story. Gate `test-presence`; record `testing` (command, result, coverage).
- Mandatory for every screen: `skills/socket-pattern/SKILL.md`. Define sibling contracts first, viewmodel implements Model + View, component implements View + Controller. See `stacks/angular/README.md`; shared components/application shell are not screens.
- OBSERVABILITY is mandatory: register an API-scoped correlation-id/W3C traceparent interceptor, centralized ErrorHandler (including HTTP failure reporting), and basic CLS/INP/LCP web-vitals. Reuse active trace context where present; never send telemetry headers to untrusted origins. Allowlisted error codes/numeric metrics only: no PII, full NIF, secrets, URLs, bodies, form values or raw error messages/stacks/element attribution. Run observability and record `observability` status/evidence, runtime signals and privacy checks before review/delivery; distinct `.review` evidence before delivery. The lexical gate cannot verify wiring, live propagation or data safety; follow POLICY.

- Use only the generated TypeScript client at the pinned contract version. No hand-written DTOs. Backend-owned contract mode: `npm run generate:contracts` then `npm install` (the package is built by the backend Maven build).
- Do not begin a dependent implementation US until a human-approved OpenAPI revision and the Java DTO/TypeScript client generated from that same revision are verified. If required contract data is missing, return to backend modeling; never add a local rule or fallback.
- Business rules ALWAYS belong in the backend, in both contract layouts. Never own formulas, business constants, limits, business defaults or business-rule validations in viewmodels, services, pages, templates or helpers. Only present/format data, collect input and call the generated client; get business data, constraints, defaults and validation decisions through the backend's approved OpenAPI contract. Missing data reopens the model step for human approval and regeneration, not a local fallback.
- Socket viewmodels own UI state (loading/error/presentation), not business rules. Bind backend-supplied metadata and display backend validation decisions; never reimplement the policy behind them.
- Until the backend is ready, use the generated mock (Prism/MSW) from the same spec.
- Neutral components; no brand tokens until the Design System arrives (`stacks/angular/design-system/`).
- Follow `angular-ui-rules` (accessibility lint preset + design checklist).
- Tests carry `US-xxx/AC-yy`. Gates: build, lint, test, no-handwritten-dtos, i18n-parity, socket-pattern, frontend-business-rules; pass `--record <run-record.json>` for coding-guidelines and frontend-business-rules evidence before review. Record `frontendBusinessRules` with `status: go`, execution `evidence`, approved OpenAPI `contract` reference; missing/failing evidence blocks review/delivery. The lexical gate is not proof: a distinct reviewer must record `frontendBusinessRules.review` (`status: go`, evidence of backend ownership including undetected rules) before delivery. Human approvals remain mandatory.
- Skills: `stacks/angular/skills/` and the socket-pattern skill.
