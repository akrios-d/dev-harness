# Backend

Repo: `backend` (Java 21, Spring Boot 4, Maven, Spring Modulith).

- Work inside the module named by the US. Expose a public API only at the module root; internals stay in sub-packages.
- Use DTOs from the pinned contracts artifact. Never redefine them.
- Prefer domain events between modules.
- Tests: unit, `@ApplicationModuleTest`, and a spec-conformance test. Test names or annotations carry `US-xxx/AC-yy`.
- Gate: `./mvnw verify` (includes Modulith verify). Do not skip tests or use `--no-verify`.
- Skills: `stacks/java/skills/`.
