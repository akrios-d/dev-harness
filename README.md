# Team Harness (Angular + Java)

Shared base for AI-assisted delivery with GitHub Copilot and Devin.
Spec-first: the OpenAPI contract and functional design live in `contracts`;
`backend` (Java 21, Spring Boot 4, Maven, Spring Modulith) and `frontend` (Angular)
consume what `contracts` publishes.

> Status: v0.1 draft. The Devin adapter is unvalidated until a pilot run.

## Repositories

| Repo | Purpose |
| --- | --- |
| `contracts` | OpenAPI, functional design, architecture docs (ADR, C4). CI publishes Java DTOs (Maven) and the TypeScript client (npm). |
| `backend` | Java 21, Spring Boot 4, Maven wrapper, Spring Modulith. |
| `frontend` | Angular 21 (pinned). Uses only the generated client. |
| `harness` (this repo) | Policy, briefs, skills, gates, adapters. Projects link via a `.harness/` launcher. |

## Flow per user story

1. **Readiness**: DoR gate on the approved US and ACs.
2. **Model** (prerequisite): PR to `contracts` with OpenAPI, functional design and ADR if needed. Human approval.
3. **Publish**: contracts CI releases DTOs + TS client with a new version.
4. **In parallel**: backend module and frontend, each bumping to that contract version.
5. **Gates, review, delivery** per repository. Humans commit and merge.

## Try it now

`examples/` has a working contracts, backend and frontend sample. See `examples/README.md`. For real projects, create the `contracts`, `backend` and `frontend` repositories from these folders (the `contracts` folder is the template for the contracts repo).

## Layout

- `examples/`: runnable sample (contracts, backend, frontend).
- `core/`: briefs per role (incl. `architect` for architecture docs), templates (handoff, run-record, finding, architecture-doc).
- `stacks/java`, `stacks/angular`: stack skills; `stacks/angular/design-system/` is empty until the client provides it.
- `skills/`: curated generic skills (coding, commits, PR, review, conflicts, security, e2e, requirements, socket-pattern). Refresh with `node scripts/sync-skills.mjs <source-skills-dir>`. Stack skills for Java and Angular are in `stacks/`.
- `gates/`: deterministic checks (Node, no dependencies).
- `adapters/`: notes per tool; the files are generated into each project by `setup.mjs`.
- `scripts/`: `setup.mjs` (link project, generate Copilot agents and Devin prompt), `next.mjs` (driver: prints the next step for a US), `sync-skills.mjs`, `intake.mjs` (legacy-migration intake: validates a `specs/` package and its generated user stories, converts them to harness US files and reports blockers).
- `docs/PLAN.md`, `docs/PILOT.md`: decisions, roadmap, pilot checklist.

## Quick start

```bash
node scripts/setup.mjs /path/to/backend  --stack java
node scripts/setup.mjs /path/to/frontend --stack angular
node .harness/gates.mjs              # run from the project root
```

Legacy migration (for example a low-code platform): the package from the analysis tool is not trusted, it is validated on entry.

```bash
node scripts/intake.mjs --specs <specs> --stories <GeneratedUserStories> --out <contracts> [--decisions decisions.json]
```

`decisions.json` is where humans approve stories and resolve ambiguities: `{"approved": ["US-001"], "resolved": {"AMB-F-001": "decision or ASSUMPTION: ..."}}`. Stories stay `Readiness: blocked` (the driver says no-go) until approved and all their ambiguities are decided. Output: `contracts/functional/US-*.md` and `INTAKE-REPORT.md`.

See `POLICY.md` for the rules and `docs/PLAN.md` for the roadmap.
