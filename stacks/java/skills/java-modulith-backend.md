---
name: java-modulith-backend
description: Implement a US in a Spring Boot 4 / Java 21 / Maven Spring Modulith backend using contract-generated DTOs.
---

# Java Modulith backend

- Java 21, Boot 4.0.x, Maven wrapper (`./mvnw`). Pin plugin versions; confirm they support Java 21.
- One top-level package per module. Public API at the module root; internals in sub-packages.
- Inter-module calls via events (`@ApplicationModuleListener`); keep the event publication registry enabled.
- Add a test: `ApplicationModules.of(Application.class).verify()`; document with `Documenter`.
- DTOs come from the contracts Maven artifact; never redefine them.
- Add a spec-conformance test (validate responses against the OpenAPI spec).
- Boot 4 notes: Jackson 3 (`tools.jackson`), `@MockitoBean`, modular starters.
- Tag tests with `US-xxx/AC-yy`.
