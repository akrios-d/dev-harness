# Frontend

Repo: `frontend` (Angular, LTS pinned).

- Use only the generated TypeScript client at the pinned contract version. No hand-written DTOs.
- Until the backend is ready, use the generated mock (Prism/MSW) from the same spec.
- Neutral components; no brand tokens until the Design System arrives (`stacks/angular/design-system/`).
- Follow `angular-ui-rules` (accessibility lint preset + design checklist).
- Tests carry `US-xxx/AC-yy`. Gate: build, lint, test, `gates/no-handwritten-dtos`.
- Skills: `stacks/angular/skills/` and the socket-pattern skill.
