# Contract Flow

Contract Flow is a **harness convention and delivery flow**, not a new or
replacement architecture. It connects approved requirements, contract ownership,
generation, implementation and evidence.

## Ownership and flow

1. Start from a human-approved user story and testable acceptance criteria.
2. Give the hand-written OpenAPI contract a clear owner: the backend in the
   recommended layout, or the separate contracts repository in the alternative.
   Human approval precedes implementation of a changed contract.
3. Generate Java DTOs and the TypeScript client from the same approved contract
   revision. Never redefine or hand-edit generated types.
4. Keep business rules, constraints, defaults and validation decisions in the
   backend. The frontend consumes the generated contract/client and owns UI
   state, presentation and user actions, not business policy.
5. Verify gates, runtime behavior and independent review evidence before delivery.
   Missing contract metadata reopens model approval; it does not authorize
   frontend rules or invented defaults.

The result is a traceable path from one approved contract owner to both
implementations, with explicit responsibility for business rules and UI state.

## Relationship to architecture

| Concept | What it describes | Relationship to Contract Flow |
|---|---|---|
| **Hexagonal / Ports & Adapters** | Ports, adapters and dependency direction that isolate application/domain logic from infrastructure | Used by the Java boundary conventions; Contract Flow does not redefine or replace Hexagonal architecture |
| **MVVM** | Organization of view, viewmodel and UI state | Used by the frontend conventions; Contract Flow adds delivery ownership and contract-generation responsibilities, not a replacement UI architecture |
| **Dependency Inversion** | Dependencies on abstractions rather than concrete infrastructure | Supports replaceable boundary implementations and focused tests; not invented by this harness |

## Implementation conventions

Java business boundaries use module-root inbound I* APIs, framework-free
use cases/domain, and internal outbound ports implemented by infrastructure
adapters. Controllers/listeners call inbound ports; infrastructure wires them.

Angular screens define sibling Model, View and Controller contracts first.
The viewmodel implements Model + View and owns fetching and UI state; the page
implements View + Controller and delegates actions. Templates bind state and
call controller methods. The generated client supplies backend contract data.

Ports are required at these boundaries, not for every entity/helper. Shared
non-screen components and application shells are explicitly not-applicable to
the Angular structural gate, not exempt from backend business ownership.

These structures support isolated tests and replaceable adapters. The gates
are lexical checks, not proof of correct business behavior, actual execution
or human approval. Existing gate behavior is unchanged.

See [README-frontend.md](./README-frontend.md),
[README-backend.md](./README-backend.md) and [SKILL.md](./SKILL.md).

## Consumer setup

The public skill is `contract-flow`, gate IDs are `contract-flow` and
`contract-flow-java`, and run-record evidence uses `contractFlow`.

Rerun setup from the local harness checkout with the same stack/contracts mode
to install `.github/skills/contract-flow/` and refresh generated prompts and the
local link. Review and transfer any local edits before refreshing generated
files or installed skills. The curated skill source used by
`scripts/sync-skills.mjs` must provide the `contract-flow` directory.
