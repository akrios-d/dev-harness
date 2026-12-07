# Frontend

Repo: `frontend` (Angular 21, pinned).

- Mandatory for every implementation: `skills/coding-guidelines/SKILL.md`; record assumptions, success criteria, scope review, check evidence and every AC in the handoff/run-record.
- Mandatory for an explicitly authorized commit: `skills/conventional-commit/SKILL.md`; no automatic commit/push.
- Mandatory for every screen: `skills/socket-pattern/SKILL.md`. Define sibling contracts first, viewmodel implements Model + View, component implements View + Controller. See `stacks/angular/README.md`; shared components/application shell are not screens.

- Use only the generated TypeScript client at the pinned contract version. No hand-written DTOs. Backend-owned contract mode: `npm run generate:contracts` then `npm install` (the package is built by the backend Maven build).
- Until the backend is ready, use the generated mock (Prism/MSW) from the same spec.
- Neutral components; no brand tokens until the Design System arrives (`stacks/angular/design-system/`).
- Follow `angular-ui-rules` (accessibility lint preset + design checklist).
- Tests carry `US-xxx/AC-yy`. Gates: build, lint, test, no-handwritten-dtos, i18n-parity, socket-pattern; pass `--record <run-record.json>` for coding-guidelines evidence before review.
- Skills: `stacks/angular/skills/` and the socket-pattern skill.
