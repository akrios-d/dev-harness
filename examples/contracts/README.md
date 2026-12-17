# Contracts

Optional third application repository for independent teams/release cadences
(`setup.mjs --contracts repo` on backend and frontend). The recommended two-repo
layout instead keeps the model in the backend; see `../two-repo/`.

Spec-first source of truth: OpenAPI, functional design and architecture docs.

- `openapi/`: one file per Modulith module, semver per file.
- `openspec/`: OpenSpec stable specs (AS IS) and changes (TO BE deltas with scenarios, approvals).
- `architecture/`: `overview.md` (architecture doc, template in the harness `core/templates/architecture-doc.md`), `modules.md` (module map), `adr/`. Diagrams are Mermaid.
- CI: Spectral lint, openapi-diff breaking-change check, TS types (`npm run generate:ts`) and Java DTOs (`./mvnw package`, Boot 4 BOM). On `v*` tags it publishes the npm package and Maven artifact; registries and secrets must be configured first.
- Local: `npm install && npm run lint && npm run generate:ts && ./mvnw package`; `npm run mocks` starts a Prism mock.

Changes go through PR with human approval before backend and frontend start.
