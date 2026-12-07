# Angular screen conventions (mandatory)

Every screen follows `skills/socket-pattern/SKILL.md` (MVVM hexagonal), regardless of contracts-repo mode. Setup installs it alongside coding-guidelines and conventional-commit in the project's skill directory.

| File | Responsibility |
| --- | --- |
| `orders.contracts.ts` | Export one non-empty `IModel`, `IView`, `IController`, or a consistent domain prefix (`IOrdersModel`, `IOrdersView`, `IOrdersController`). Inherited ports and nested member types are allowed. |
| `orders.viewmodel.ts` | Import sibling contracts; implement Model + View; own fetching, state, derived values and mutations. Scope the viewmodel to the screen via component providers (class or injection token). |
| `orders.page.ts` | Import sibling contracts; implement the same View + Controller; delegate view state and actions. Routing, translation and awaiting model outcomes for navigation are UI responsibilities, not data access. Type-only imports are allowed. |
| `orders.page.html` | Bind exposed view state and invoke controller methods. Move comparisons, ternaries, filtering, mutations and data operations to the viewmodel. Form changes call controller handlers, not `signal.set` from the template. |

Small shared visual components and the root router shell are not screens. `gates/socket-pattern.mjs` detects `@Component` files ending in `.page.ts` plus directly imported eager `component:` and literal lazy `loadComponent: ... import('./...')` targets. A route target named `orders.component.ts` or `orders.ts` uses `orders.contracts.ts` and `orders.viewmodel.ts`. Non-screen components are explicitly reported **not-applicable**, not silently skipped. Generated code and specs are excluded.

Run `node <harness>/gates/socket-pattern.mjs` from the project, or the normal Angular gates. The dependency-free gate checks literal local imports, non-empty ports, shared `implements`, HTTP/data-service access, state transformations and template expressions. It is a conservative lexical check, **not a TypeScript compiler or semantic proof**: path-alias/barrel/dynamically composed routes must use `.page.ts` names for detection; generics/complex interface declarations may require review or simpler declarations. Type-check/lint/tests and a distinct reviewer remain required. Review verifies actual methods match the contracts, model isolation, per-screen provider scope and absence of hidden data logic.

`examples/frontend` and `examples/two-repo/frontend` demonstrate the pattern with component-scoped viewmodels, generated types, i18n and unchanged HTTP behavior.
