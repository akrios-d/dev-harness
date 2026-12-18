# Angular screen conventions (mandatory)

Every screen follows `skills/contract-flow/SKILL.md` (MVVM hexagonal), regardless of contracts-repo mode. Setup installs it alongside coding-guidelines and conventional-commit in the project's skill directory.

**Folder per screen (mandatory).** Every screen lives in its own folder named after it, e.g. `pages/orders/orders.{contracts,viewmodel,page}.ts` + `orders.page.html` (plus its spec). Never mix several screens' files in one folder. `contract-flow` treats the old flat layout (or two screens sharing a folder) as a **failure**, not a warning; migrate by moving the files into `<screen>/` and fixing imports/routes.

| File | Responsibility |
| --- | --- |
| `orders.contracts.ts` | Export one non-empty `IModel`, `IView`, `IController`, or a consistent domain prefix (`IOrdersModel`, `IOrdersView`, `IOrdersController`). Inherited ports and nested member types are allowed. |
| `orders.viewmodel.ts` | Import sibling contracts; implement Model + View; own fetching, UI state, presentation derivations and UI mutations, never business rules. Scope the viewmodel to the screen via component providers (class or injection token). |
| `orders.page.ts` | Import sibling contracts; implement the same View + Controller; delegate view state and actions. Routing, translation and awaiting model outcomes for navigation are UI responsibilities, not data access. Type-only imports are allowed. |
| `orders.page.html` | Bind exposed view state and invoke controller methods. Move UI comparisons, ternaries, filtering and mutations to the viewmodel; business derivations go to the backend, not the viewmodel. Form changes call controller handlers, not `signal.set` from the template. |

Small shared visual components and the root router shell are not screens. `gates/contract-flow.mjs` detects `@Component` files ending in `.page.ts` plus directly imported eager `component:` and literal lazy `loadComponent: ... import('./...')` targets. A route target named `orders.component.ts` or `orders.ts` uses `orders.contracts.ts` and `orders.viewmodel.ts`. Non-screen components are explicitly reported **not-applicable**, not silently skipped. Generated code and specs are excluded.

Run `node <harness>/gates/contract-flow.mjs` from the project, or the normal Angular gates. The dependency-free gate checks literal local imports, non-empty ports, shared `implements`, HTTP/data-service access, state transformations and template expressions. It is a conservative lexical check, **not a TypeScript compiler or semantic proof**: path-alias/barrel/dynamically composed routes must use `.page.ts` names for detection; generics/complex interface declarations may require review or simpler declarations. Type-check/lint/tests and a distinct reviewer remain required. Review verifies actual methods match the contracts, model isolation, per-screen provider scope and absence of hidden data logic.

`examples/frontend` and `examples/two-repo/frontend` demonstrate the pattern with component-scoped viewmodels, generated types, i18n and unchanged HTTP behavior.

## OBSERVABILITY (mandatory)

Register an API-scoped `HttpInterceptorFn` supplying `X-Correlation-ID` and W3C
`traceparent` (reuse active context with full browser tracing). Never send these
headers to untrusted origins; cross-origin APIs need an explicit allowlist and
matching CORS header policy. The examples create a request trace context for
same-origin `/examples/` calls; they do not export browser spans or implement a
full browser tracing SDK.

Register a centralized `ErrorHandler`, route HTTP failures through it without
swallowing them, and initialize web-vitals `onCLS`, `onINP`, `onLCP`. Report only
fixed event codes and numeric name/value metrics, not PII, full NIFs, secrets,
raw error messages/stacks, URLs, form values, metric IDs or element attribution.
The examples use a minimal JSON console sink; production needs an approved,
access-controlled telemetry sink/retention policy. Omit personal data; mask any
explicitly justified identifier before logging, never after transmission.

Run `node <harness>/gates/observability.mjs --stack angular` (also in normal gates).
Record `observability` status/evidence/signals/privacy before review and distinct
`.review` evidence before delivery. The lexical check looks for an interceptor,
ErrorHandler/provider registration and web-vitals calls, excluding comments and
tests. It cannot resolve imports/DI, prove initialization, live trace continuity,
export or privacy. Exercise failures, verify backend trace/log correlation and
inspect real telemetry payloads independently.

## Backend-owned business rules (mandatory)

In both contract layouts, business rules ALWAYS belong in the backend: formulas, business constants, limits, business defaults and business-rule validations. Angular only presents/formats data, collects input and calls the generated client. Business data, constraints, defaults and validation decisions must come from the backend's human-approved OpenAPI contract. Bind returned metadata (for example `[max]="constraints.maximum"`), display backend error codes through i18n, and format with locale-aware pipes; never calculate totals, infer eligibility, invent defaults or duplicate validation policy locally. Missing metadata reopens the model step for human approval and regeneration.

Contract Flow still applies. The viewmodel owns loading/error/UI state and delegates data access; it does not become a frontend business layer. This rule covers shared components, services and helpers too, even where the Contract Flow gate says not-applicable.

Run `node <harness>/gates/frontend-business-rules.mjs` from the frontend root, or normal Angular gates. The small dependency-free lexical heuristic scans handwritten `src/**/*.ts` (including viewmodels, services, pages and helpers) and `src/**/*.html`, including literal inline Angular templates. It flags:

- Numeric initializers/defaults (`taxRate = 0.2`, `minimumAge = signal(18)`, `{ quantity: 1 }`) using a small business-name vocabulary.
- Arithmetic with business-named operands (`price * quantity`, `amount * 0.2`), numeric comparisons and fallbacks (`age >= 18`, `balance ?? 0`).
- Literal numeric `Validators.min/max/minLength/maxLength` calls and template `min/max/minlength/maxlength/step` constraints (static or bound). Bind backend metadata instead.

Comments/strings, conventional generated directories (`generated`, `api-client`, `__generated__`), generated TS suffixes, declarations, specs/tests and `__tests__` are excluded. Numeric formatting arguments/pipe formats, UI loading/error state, HTTP status comparisons, loop/index counters and CSS sizing are not targets; presentation-named operands (width/height/size/spacing/etc.) are ignored. No blanket numeric-literal ban and no suppression framework.

**Limitations:** no type checking, symbol resolution or data-flow analysis. Vocabulary matching can miss unusual names, imported/named constants, nonnumeric/boolean policies, aliases, split/complex expressions, dynamic templates and generated code outside conventional paths. Ambiguous business/presentation names can produce false positives; resolve with clear UI naming or backend ownership, not a local rule exemption. Passing is not semantic proof. The distinct reviewer must inspect all business behavior and trace it to backend enforcement and the approved contract, including heuristic blind spots.

Before review, record `frontendBusinessRules` in the run-record: `status: go`, command/log in `evidence`, approved OpenAPI reference in `contract`. Missing/failing/pending/not-applicable evidence blocks the frontend driver before review/delivery. Normal gates without `--record` report evidence as pending, not approval-ready. Before delivery, the distinct reviewer records `frontendBusinessRules.review` (`status: go`, code/backend/contract evidence of ownership and actual execution). Human model and DoD approvals remain required; neither record proves review occurred.

## Tests

Each screen folder must contain `<screen>.viewmodel.spec.ts` and `<screen>.page.spec.ts`; `test-presence` fails otherwise. Cover happy, validation and error paths per user story (tag `<capability>/<requirement>/<scenario>`). The gate checks presence only, not quality.

## Lint

Lint must finish with **0 errors and 0 warnings**; fix code, never suppress rules. `@angular-eslint/use-lifecycle-interface` is enabled explicitly as an error in `eslint.config.js` (`class X implements OnInit` whenever `ngOnInit` etc. is defined); a harness test checks the examples keep it active.
