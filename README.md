# Team Harness (Angular + Java)

Shared base for AI-assisted delivery with GitHub Copilot and Devin.
Spec-first, with **two application repositories (recommended/default)**: `backend`
owns the hand-written OpenAPI contract and functional/architecture docs; Maven
generates Java DTOs and the TypeScript client consumed by `frontend`.
A separate `contracts` repository is an explicit three-repo alternative.

> Status: v0.1 draft. The Devin adapter is unvalidated until a pilot run.

**Mandatory skills:** coding-guidelines for all implementation, Socket Pattern for Angular screens and Java business boundaries, conventional-commit when a commit is explicitly authorized. backend-security-review for Java backend review. Setup installs the three common skills into `.github/skills/` of both stacks, plus backend-security-review for Java. Other skills are not newly mandatory. No automatic commits, pushes or approvals.

**Backend-only business rules (mandatory):** all business formulas, constants, limits, defaults and business-rule validations live in the backend. Angular only presents/formats data, collects input and calls the generated client. Business data, constraints, defaults and validation decisions must arrive through the backend's human-approved OpenAPI contract in **both** layouts. Missing contract data reopens the model step, never a frontend fallback. Socket viewmodels own UI state, not business rules.

**Spring configuration (mandatory):** ALWAYS `application.yaml`, with `application-<profile>.yaml` for profiles/tests; never `application*.properties` or `.yml`. Java gates include `spring-config-yaml`, a dependency-free filename check under `src/main/resources` and `src/test/resources` (including modules/nested folders). Run it directly with `node <harness>/gates/spring-config-yaml.mjs` from the backend root. Record `springConfigYaml` (`status: go`, command/log in `evidence`) before backend review/delivery; missing/failing evidence blocks the driver. YAML syntax, imports and runtime behavior remain build/test/reviewer duties. Both examples retain port 8089 in YAML.

## Repositories (recommended two-repo architecture)

| Repo | Purpose |
| --- | --- |
| `backend` | Java 21, Spring Boot 4, Maven wrapper, Spring Modulith. Owns `openapi/*.yaml`, `docs/functional/` and `docs/architecture/` (ADR, C4). Maven generates Java DTOs and `@team/contracts` in `target/`. All business rules live here. |
| `frontend` | Angular 21 (pinned). Uses only the generated client. |
| `harness` (this tooling repo, not an application repo) | Shared policy, briefs, skills, gates, adapters. Both application repos link via a `.harness/` launcher. |

### Two-repo mode (backend-owned contract)

Contract-first without a third repo. The `backend` repo owns the hand-written `openapi/*.yaml` and `docs/` (functional, architecture); Maven generates everything from it:

| Output | Where | How |
| --- | --- | --- |
| Java DTOs (per module, in `<module>.web.dto`) | `backend/target/generated-sources` | `openapi-generator-maven-plugin` |
| `@team/contracts` TypeScript package | `backend/target/generated-clients/typescript` | `exec-maven-plugin` runs `contracts-ts/generate.mjs` (openapi-typescript; needs node/npm; `-Dcontracts.ts.skip=true` for Java-only builds) |

Frontend: `"@team/contracts": "file:../backend/target/generated-clients/typescript"`; `npm run generate:contracts` runs the backend `./mvnw generate-sources`; then run `npm install`. `mvn clean` removes the package until regenerated. Link with `node scripts/setup.mjs <path> --stack java|angular` (`--contracts backend` is the default); the driver reads the story with `--contracts <backend>/docs`. Working sample: `examples/two-repo/`.

### Alternative: three application repositories

Choose `--contracts repo` explicitly on **both** application repos when independent
teams or release cadences justify it. Only in this layout does `contracts` exist:
it owns `openapi/`, `functional/` and `architecture/`; its CI publishes the Maven
Java DTO artifact and npm TypeScript client. Backend and frontend pin the approved
contract version. The harness is still shared tooling, not a fourth application
repo. Working sample: `examples/contracts`, `examples/backend`, `examples/frontend`.
Existing `.harness/install.json` mode selections are preserved until setup is rerun.

## OBSERVABILITY (mandatory)

Both layouts require Spring Boot 4 Actuator (health/readiness/liveness, info,
metrics), Micrometer + OpenTelemetry/OTLP, W3C `traceparent` frontend -> backend,
JSON logs with `traceId`/`spanId`/validated `correlationId`, and bounded business
metrics per Modulith module. Configure Spring only in `application.yaml`; keep
management access private/protected. Angular registers an API correlation/trace
interceptor, centralized `ErrorHandler` and CLS/INP/LCP web-vitals.

Never log PII, secrets or full NIFs: omit personal fields, or mask before logging
where explicitly justified. Do not capture bodies, tokens, sensitive URLs or raw
frontend errors. Both example layouts use privacy-safe events and local management
listeners; collector export/production controls still need environment setup.

Run `node <harness>/gates/observability.mjs --stack java|angular` from each repo
(also in the normal runner). Before review record `observability.status: go`,
command/log `evidence`, runtime `signals` and `privacy` checks; before delivery
record independent `.review` evidence. Missing/failing evidence blocks the driver.
**This is a lexical heuristic**, not proof of export, context continuity,
redaction, security or instrumentation quality. See `POLICY.md` for limits and
review duties. Rerun setup to refresh existing adapter instructions.

## Flow per user story

1. **Readiness**: DoR gate on the approved US and ACs.
2. **Model** (prerequisite): change `backend/openapi/` and `backend/docs/` with OpenAPI, functional design and ADR if needed. Human approval before implementation.
3. **Generate**: backend Maven generates DTOs + TS client from the approved spec version; no separate publication step. In the three-repo alternative, model changes go to `contracts` and its CI publishes versioned artifacts.
4. **In parallel**: backend module and frontend using the same approved contract version.
5. **Gates, review, delivery** per repository. Humans commit and merge.

## Sensitive integrations (mandatory)

Real client integration names, hosts/endpoints, upstream contracts and credentials
must never enter this harness or tracked/generated projects, including private
forks. Model generic capability ports with mock adapters; keep
`docs/integrations.md` to capability/input/output/state only. Real details live
only in ignored `private/` files and external `application-private.yaml`, using
the explicitly activated `private` profile. Setup installs both ignore rules;
it never seeds real data. Do not package private files or send them to the
frontend. The examples disable mocks under `private` and fail without approved
private wiring, rather than silently using synthetic data.

Both runners include `sensitive-data`; standalone:
`node <harness>/gates/sensitive-data.mjs`. It scans Git-index and working text,
including nonignored new files, for internal host/network patterns,
authentication paths, literal credentials and optional local denylist terms
(`private/denylist.txt`, ignored). Values are redacted in findings. Record
`sensitiveIntegrations` status/evidence before review and independent `.review`
evidence before delivery; missing/failing evidence blocks the driver.
**Heuristic only:** not Git-history/binary inspection or proof that names,
schemas, encoded data or unknown hosts are safe. Synthetic/loopback/public
documentation examples are permitted; nontext artifacts need manual review.
See POLICY for external private-profile setup, incident handling and limits.

## Execution and AI usage telemetry

The shared `scripts/execution-telemetry.mjs` CLI links per-run, US, stage,
agent, gate, decision, correction and human-intervention events to a run-record.
It stores details only under the consumer's Git-ignored
`private/harness-telemetry/`. Copilot OpenTelemetry JSON/JSONL usage can be
imported when the run has explicit start/end events. Missing usage stays
unavailable, reported zero stays zero, and cost remains unavailable unless a
dated, explicit tariff is supplied. The CLI does not change consumer wrappers;
use an explicit harness checkout path when invoking it. See
[`docs/execution-telemetry.md`](docs/execution-telemetry.md) for its commands,
data semantics and limitations.

## Evidence-bound workflow controls

The next-step driver requires a deterministic readiness score and current,
hash-bound evidence before progressing. Backend/frontend implementation for a
changed contract remains blocked until human approval and Java DTO/TypeScript
client artifacts match the same OpenAPI revision. Approved task context,
review proofs, bounded correction and a non-destructive content/scope guard are
available as shared commands; they do not replace existing gates or human
approvals. See [`docs/governed-workflow.md`](docs/governed-workflow.md) for
run-record fields, activation order and CLI syntax, and
[`docs/arquitetura-global-modernizacao.md`](docs/arquitetura-global-modernizacao.md)
for the global process view and implementation-status distinctions.

## Try it now

Start with `examples/two-repo/`: create only `backend` and `frontend` repositories from those folders. `examples/contracts`, `examples/backend` and `examples/frontend` demonstrate the optional three-repo layout. See `examples/README.md`.

## Layout

- `examples/`: recommended `two-repo/` sample and alternative separate-contracts sample.
- `core/`: briefs per role (incl. `architect` for architecture docs), templates (handoff, run-record, finding, architecture-doc).
- `stacks/java`, `stacks/angular`: stack skills; `stacks/angular/design-system/` documents the configurable Design System lookup (no package is bundled). `skills/client-rules/` holds the client's best-practice documents (filled per project).
- `skills/`: curated generic skills (coding, commits, PR, review, conflicts, security, e2e, requirements, socket-pattern). Refresh with `node scripts/sync-skills.mjs <source-skills-dir>`. Stack skills for Java and Angular are in `stacks/`.
- `gates/`: deterministic checks (Node, no dependencies).
- `adapters/`: notes per tool; the files are generated into each project by `setup.mjs`.
- `scripts/`: `setup.mjs` (link project, generate Copilot agents and Devin prompt), `next.mjs` (driver: prints the next step for a US), `execution-telemetry.mjs` (private run log, usage import and report), `readiness-score.mjs`, `evidence.mjs`, `task-context.mjs`, `change-guard.mjs`, `sync-skills.mjs`, `intake.mjs` (legacy-migration intake: validates a `specs/` package and its generated user stories, converts them to harness US files and reports blockers).
- `docs/PLAN.md`, `docs/PILOT.md`: decisions, roadmap, pilot checklist.

## Quick start

```bash
node scripts/setup.mjs /path/to/backend  --stack java
node scripts/setup.mjs /path/to/frontend --stack angular
# default: backend owns the contract; alternative: add --contracts repo to both
node .harness/gates.mjs              # run from the project root
```

Before review, fill `core/templates/run-record.json` and the handoff with assumptions, verifiable goals, scope trace, every AC, real checks and disclosed unverified work:

```bash
node .harness/gates.mjs --us <US.md> --record <run-record.json>
node <harness>/gates/conventional-commit.mjs <message-file>  # format check only, no commit/network
```

Socket Pattern gates run on both stacks; the coding-guidelines evidence gate runs with `--record` (otherwise explicitly pending). The security-review evidence gate (`gates/security-review.mjs`, Java) also runs with `--record` and the driver will not advance a backend run to review/delivery without it. These checks establish minimum structure/evidence, not semantic correctness or human approval. See `stacks/angular/README.md`, `stacks/java/skills/java-modulith-backend.md` and `POLICY.md` for conventions and review duties.

Angular also runs `gates/frontend-business-rules.mjs`: a dependency-free lexical heuristic for numeric business constants/defaults, formulas, thresholds and literal validation constraints in frontend source/templates. It avoids common UI/formatting patterns; it is **not semantic proof**. See [covered patterns and limitations](stacks/angular/README.md#backend-owned-business-rules-mandatory). Record `frontendBusinessRules.status: go`, command/log evidence in `evidence`, and the approved OpenAPI reference in `contract`; missing/failing evidence cannot advance the frontend driver to review/delivery, even with green readiness/DoD flags. Before delivery a distinct reviewer records `frontendBusinessRules.review` (`status: go`, evidence), tracing business ownership including rules the gate misses. Neither record substitutes for human model/DoD approval. Re-run setup for existing projects to refresh generated adapter instructions.

Angular also runs `gates/visual-fidelity.mjs` with `--record`: it judges the project's visual report (layout diff against the approved US screenshot plus axe) against explicit limits, giving `go`, `partial` (only human-accepted known diffs, capped) or no-go; see `stacks/angular/visual-fidelity.md`. Before building components, `node scripts/ds-lookup.mjs --screens <screens.json> --package <ds-package>` (or `--record`) reports per screen what the Design System provides, what the project has, what to build and what waits on a design decision. `skills/client-rules/` is installed in each project; its documents are listed in the task-context manifest and outrank generic best practices, never security/privacy or backend business-rule ownership.

For backend-owned new/changed contracts, the driver stays at the model step until the run-record records actual human `modelApproval` (`status`, `approvedBy`, `evidence`). It detects this mode from setup or `<backend>/docs`; `--contracts-mode backend|repo` overrides detection. A spec version does not approve the model.

Legacy migration (for example a low-code platform): the package from the analysis tool is not trusted, it is validated on entry.

```bash
node scripts/intake.mjs --specs <specs> --stories <GeneratedUserStories> --out <contracts> [--decisions decisions.json]
```

`decisions.json` is where humans approve stories and resolve ambiguities: `{"approved": ["US-001"], "resolved": {"AMB-F-001": "decision or ASSUMPTION: ..."}}`. Stories stay `Readiness: blocked` (the driver says no-go) until approved and all their ambiguities are decided. Output: `contracts/functional/US-*.md` and `INTAKE-REPORT.md`.

See `POLICY.md` for the rules and `docs/PLAN.md` for the roadmap.
