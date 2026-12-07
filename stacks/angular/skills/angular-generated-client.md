---
name: angular-generated-client
description: Implement a US in Angular using only the generated TypeScript client and the generated mock.
---

# Angular with generated client

- Pin Angular 21 (exact 21.x) in `package.json`; use standalone components and signals.
- Depend on the generated `@team/contracts` package. Separate contracts repo: the published npm package at the exact contract version of the US. Backend-owned contract (two repos): `"@team/contracts": "file:../backend/target/generated-clients/typescript"`; run `npm run generate:contracts` (calls the backend Maven `generate-sources`, needs node/npm) before `npm install`. `mvn clean` in the backend removes the package until it is regenerated; it is never committed.
- Never write DTOs by hand. Map generated types to view models in adapters only if needed.
- Until the backend is ready, run the Prism/MSW mock generated from the same spec.
- Neutral components. Leave `stacks/angular/design-system/` untouched until the client provides it.
- Socket Pattern (MVVM hexagonal) is mandatory for every screen; follow `skills/socket-pattern/SKILL.md` and `stacks/angular/README.md`. Data access belongs in the viewmodel; the component only delegates.
- Tag tests with `US-xxx/AC-yy`.

## Internationalisation (i18n, mandatory from the first screen)
- Use Transloco: `provideTransloco` with `en` as source and `public/i18n/<locale>.json`; templates use the `transloco` pipe/directive, never literal text.
- Keep keys identical across locales (gate `i18n-parity`); follow the `ux-localisation` skill for copy and glossary.
- Format dates, numbers and currency with locale-aware pipes; no manual string formatting.
- API errors arrive as codes; map them to translated messages in the frontend.

## Authentication (when the project has it)
- Auth is handled by the backend with a session cookie. Do not implement login, tokens or refresh in Angular.
- Use an HTTP interceptor that sets `withCredentials: true` and handles CSRF (`withXsrfConfiguration`); on 401 redirect to the backend login endpoint.
