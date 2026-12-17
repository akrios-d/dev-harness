---
name: java-testing-boot4
description: Write and review tests for a Java 21 / Spring Boot 4 / Spring Modulith backend. Covers unit, module and spec-conformance tests, and AC traceability.
---

# Java testing (Boot 4, Modulith)

## Layers
- **Unit**: plain JUnit + Mockito + AssertJ for domain logic. No Spring context.
- **Module**: `@ApplicationModuleTest` boots one module; other modules are mocked. Assert published events with `Scenario`.
- **Structure**: one test calls `ApplicationModules.of(Application.class).verify()`.
- **Web slice**: `@WebMvcTest` + `MockMvc` for validation and error mapping.
- **Spec conformance**: validate real responses against the contracts OpenAPI (e.g. `swagger-request-validator` with MockMvc). A mismatch fails the build.

## Rules
- Boot 4: use `@MockitoBean` / `@MockitoSpyBean` (not `@MockBean`); Jackson 3 (`tools.jackson`) types in test helpers.
- One behaviour per test; names like `shouldRejectOrderWithoutItems`.
- Tag every test with its OpenSpec scenario ref: `@Tag("orders/create-order/happy-path")` or a comment `orders/create-order/happy-path`. The `ac-coverage` gate fails if a scenario has no test.
- Error paths are tested, not only the happy path.
- Real databases through Testcontainers when persistence matters; no H2 as a stand-in for the production DB, no `Thread.sleep`, no unexplained `@Disabled`.
- Never skip tests or hooks to make a gate green.

## Gate
`./mvnw verify` must pass, then `node .harness/gates.mjs`.
