# Team Harness (Angular + Java)

Shared base for AI-assisted delivery with GitHub Copilot and Devin.
Spec-first: the OpenAPI contract and functional design live in `contracts`;
`backend` (Java 21, Spring Boot 4, Maven, Spring Modulith) and `frontend` (Angular)
consume what `contracts` publishes. `contracts` can be a separate repo (default) or live inside `backend` (two-repo mode, see below).

> Status: v0.1 draft. The Devin adapter is unvalidated until a pilot run.

**Mandatory skills:** coding-guidelines for all implementation, Socket Pattern for Angular screens and Java business boundaries, conventional-commit when a commit is explicitly authorized. backend-security-review for Java backend review. Setup installs the three common skills into `.github/skills/` of both stacks, plus backend-security-review for Java. Other skills are not newly mandatory. No automatic commits, pushes or approvals.

**Backend-only business rules (mandatory):** all business formulas, constants, limits, defaults and business-rule validations live in the backend. Angular only presents/formats data, collects input and calls the generated client. Business data, constraints, defaults and validation decisions must arrive through the backend's human-approved OpenAPI contract in **both** layouts. Missing contract data reopens the model step, never a frontend fallback. Socket viewmodels own UI state, not business rules.

**Spring configuration (mandatory):** ALWAYS `application.yaml`, with `application-<profile>.yaml` for profiles/tests; never `application*.properties` or `.yml`. Java gates include `spring-config-yaml`, a dependency-free filename check under `src/main/resources` and `src/test/resources` (including modules/nested folders). Run it directly with `node <harness>/gates/spring-config-yaml.mjs` from the backend root. Record `springConfigYaml` (`status: go`, command/log in `evidence`) before backend review/delivery; missing/failing evidence blocks the driver. YAML syntax, imports and runtime behavior remain build/test/reviewer duties. Both examples retain port 8089 in YAML.

## Repositories

| Repo | Purpose |
| --- | --- |
| `contracts` | OpenAPI, functional design, architecture docs (ADR, C4). CI publishes Java DTOs (Maven) and the TypeScript client (npm). |
| `backend` | Java 21, Spring Boot 4, Maven wrapper, Spring Modulith. |
| `frontend` | Angular 21 (pinned). Uses only the generated client. |
| `harness` (this repo) | Policy, briefs, skills, gates, adapters. Projects link via a `.harness/` launcher. |

### Two-repo mode (backend-owned contract)

Contract-first without a third repo. The `backend` repo owns the hand-written `openapi/*.yaml` and `docs/` (functional, architecture); Maven generates everything from it:

| Output | Where | How |
| --- | --- | --- |
| Java DTOs (per module, in `<module>.web.dto`) | `backend/target/generated-sources` | `openapi-generator-maven-plugin` |
| `@team/contracts` TypeScript package | `backend/target/generated-clients/typescript` | `exec-maven-plugin` runs `contracts-ts/generate.mjs` (openapi-typescript; needs node/npm; `-Dcontracts.ts.skip=true` for Java-only builds) |

Frontend: `"@team/contracts": "file:../backend/target/generated-clients/typescript"`; `npm run generate:contracts` runs the backend `./mvnw generate-sources`, then `npm install`. `mvn clean` removes the package until regenerated. Link with `node scripts/setup.mjs <path> --stack java|angular --contracts backend`; the driver reads the story with `--contracts <backend>/docs`. The separate-contracts-repo mode is unchanged. Working sample: `examples/two-repo/`.

## Flow per user story

1. **Readiness**: DoR gate on the approved US and ACs.
2. **Model** (prerequisite): PR to `contracts` (or, in two-repo mode, to `backend`'s `openapi/` and `docs/`) with OpenAPI, functional design and ADR if needed. Human approval.
3. **Publish**: contracts CI releases DTOs + TS client with a new version (two-repo mode: Maven generates them from the approved spec; no publication step).
4. **In parallel**: backend module and frontend, each bumping to that contract version.
5. **Gates, review, delivery** per repository. Humans commit and merge.

## Try it now

`examples/` has a working contracts, backend and frontend sample, and `examples/two-repo/` the same flow with only backend and frontend. See `examples/README.md`. For real projects, create the `contracts`, `backend` and `frontend` repositories from these folders (the `contracts` folder is the template for the contracts repo).

## Layout

- `examples/`: runnable samples (contracts, backend, frontend; `two-repo/` for backend-owned contracts).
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
# two-repo mode (backend owns the contract): add --contracts backend to both
node .harness/gates.mjs              # run from the project root
```

Before review, fill `core/templates/run-record.json` and the handoff with assumptions, verifiable goals, scope trace, every AC, real checks and disclosed unverified work:

```bash
node .harness/gates.mjs --us <US.md> --record <run-record.json>
node <harness>/gates/conventional-commit.mjs <message-file>  # format check only, no commit/network
```

Socket Pattern gates run on both stacks; the coding-guidelines evidence gate runs with `--record` (otherwise explicitly pending). The security-review evidence gate (`gates/security-review.mjs`, Java) also runs with `--record` and the driver will not advance a backend run to review/delivery without it. These checks establish minimum structure/evidence, not semantic correctness or human approval. See `stacks/angular/README.md`, `stacks/java/skills/java-modulith-backend.md` and `POLICY.md` for conventions and review duties.

Angular also runs `gates/frontend-business-rules.mjs`: a dependency-free lexical heuristic for numeric business constants/defaults, formulas, thresholds and literal validation constraints in frontend source/templates. It avoids common UI/formatting patterns; it is **not semantic proof**. See [covered patterns and limitations](stacks/angular/README.md#backend-owned-business-rules-mandatory). Record `frontendBusinessRules.status: go`, command/log evidence in `evidence`, and the approved OpenAPI reference in `contract`; missing/failing evidence cannot advance the frontend driver to review/delivery, even with green readiness/DoD flags. Before delivery a distinct reviewer records `frontendBusinessRules.review` (`status: go`, evidence), tracing business ownership including rules the gate misses. Neither record substitutes for human model/DoD approval. Re-run setup for existing projects to refresh generated adapter instructions.

For backend-owned new/changed contracts, the driver stays at the model step until the run-record records actual human `modelApproval` (`status`, `approvedBy`, `evidence`). It detects this mode from setup or `<backend>/docs`; `--contracts-mode backend|repo` overrides detection. A spec version does not approve the model.

Legacy migration (for example a low-code platform): the package from the analysis tool is not trusted, it is validated on entry.

```bash
node scripts/intake.mjs --specs <specs> --stories <GeneratedUserStories> --out <contracts> [--decisions decisions.json]
```

`decisions.json` is where humans approve stories and resolve ambiguities: `{"approved": ["US-001"], "resolved": {"AMB-F-001": "decision or ASSUMPTION: ..."}}`. Stories stay `Readiness: blocked` (the driver says no-go) until approved and all their ambiguities are decided. Output: `contracts/functional/US-*.md` and `INTAKE-REPORT.md`.

See `POLICY.md` for the rules and `docs/PLAN.md` for the roadmap.
