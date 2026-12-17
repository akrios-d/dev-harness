# Governed workflow interfaces

This guide describes the shared harness interfaces for evidence-bound readiness,
approved task context, contract release, review proofs, bounded correction and
change-scope checks. They use the consumer repository's run-record and do not
replace existing gates or human decisions.

## Readiness score

Evaluate the current OpenSpec change against only itself and explicitly linked sources:

```sh
node <harness>/scripts/readiness-score.mjs evaluate \
  --root . \
  --record private/harness-runs/orders-flow.json \
  --change orders-flow --openspec openspec \
  --assessment private/readiness/orders-flow.json
```

For a US stored in another approved repository, set that repository's relative
root in `run-record.evidenceRoots` and pass `--change-repository <name>`. For
example, a frontend run can use the backend-owned US without copying it into
frontend. The source path is relative to that configured root.

The assessment file uses a `criteria` object keyed by the IDs in
`scripts/lib/readiness-score.mjs`. Each checklist item has `status` equal to
`complete`, `partial`, `missing`, `contradictory`, or `not-applicable`.
Complete/partial answers cite one or more `{ "id": "...", "anchor": "...",
"classification": "fact|proposal" }` references. References must resolve to a
current, human-approved source linked to the US; the US itself is a source only
when its current human approval is recorded. Keep anchors short and sanitized,
such as an AC or section identifier. A proposal is never accepted as a fact.

Weights are 25/20/20/15/10/10. Each item's value is 1, 0.5, or 0; a justified
N/A is omitted from its criterion's average and cannot add points. If every
item in a criterion is N/A, that criterion contributes zero. The raw score is
compared before display rounding:

| Raw score | Driver outcome |
|---|---|
| `< 50` | Block implementation |
| `50` to `< 85` | AI may organize gaps/questions; a human must decide and approve refinements |
| `>= 85` | Eligible to continue only after all approval, contract, evidence and guard requirements |

Critical contradictions, unverified mandatory items, stale/missing evidence,
and pending human approval block regardless of score. The stored assessment
contains per-item status, citations, gaps, weighted contributions and a
fingerprint of the current US and sources. Re-evaluation is required when
relevant content changes. The deterministic calculation does not establish
that a human or model classified the meaning of a source correctly.

## Evidence and approvals

Capture a hash-bound artifact; this records evidence but does not execute a
command or approve a change:

```sh
node <harness>/scripts/evidence.mjs capture \
  --root . --record private/harness-runs/orders-flow.json \
  --id tests-001 --kind command-log \
  --path reports/tests.log --subject src/module/Changed.java \
  --command "mvn test" --exit-code 0
```

Evidence and subjects must be text files inside the configured repository
roots, outside `private/` and dependency directories. Generated contract
artifacts may live under `target/`; their current hashes and validated source
revision are still required. Human
decisions use `--kind human-decision` and must identify the exact US or
contract revision they approve. Approval records name the artifact through
`evidenceRef`; a green status or prose alone is not evidence.

For backend-owned model changes, `modelApproval` records the approved version,
source path/repository, source SHA-256, approver and evidence reference.
`contractGeneration` records the same source revision plus separate evidence
references for generated Java DTOs and the TypeScript client. The driver
verifies that both artifacts and the approval are bound to that exact current
OpenAPI hash. Backend and frontend implementation cannot proceed until the
human approval and both generated artifacts match.

Review findings use one proof per finding: a current `test` or `command` proof
with `evidenceRef`, or an explicit `gap` that remains open and sets
`humanDecisionRequired: true`. A resolved finding also requires a current
`resolutionEvidenceRef`. Open gaps stop progression for a human decision.

## Approved task context

Add references to the run-record's `contextSources`. Each entry identifies a
source path and SHA-256, `approvalStatus: "approved"`, `approvedBy`,
`evidenceRef`, `linkedChanges`, and optional short anchors. Then prepare a
private manifest:

```sh
node <harness>/scripts/task-context.mjs prepare \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01
```

The output is under `private/harness-context/<US>/<run>.md`. It contains
repository/path/hash/approval references, not source content. The path must be
Git-ignored; directory permissions are restricted to `0700`, and the manifest
to `0600`.

## Run and change guard

Start execution telemetry and capture the content baseline before an agent or
human begins model/implementation changes. Define the allowed scope in
`run-record.scope.allowedPaths`:

```sh
node <harness>/scripts/execution-telemetry.mjs start \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01
node <harness>/scripts/change-guard.mjs snapshot \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01
node <harness>/scripts/change-guard.mjs check \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01
```

The baseline fingerprints Git status and file content, including untracked
files and repositories with no commit yet. `scripts/next.mjs` checks the latest
telemetry run (or the explicit `--run`) before advancing. Unexpected changes
return a human-decision step; files are preserved and are never reverted or
deleted. A human can update the allowed scope in the run-record and re-check.
The guard records content/status fingerprints, not file contents.

Corrections are bounded by `MAX_CORRECTION_ATTEMPTS` in
`scripts/lib/correction-policy.mjs`. Open failures remain in `recovery.failures`;
exhaustion blocks and escalates to a human instead of starting another loop.

## Driver entry point

```sh
node <harness>/scripts/next.mjs orders-flow --openspec openspec \
  --contracts ../backend/docs \
  --record private/harness-runs/orders-flow.json \
  --run run-2026-01-01
```

The driver checks current change/source hashes, readiness score, human approval,
contract release, evidence, review proofs, recovery state, existing gates and
the change guard. It reports the next step or an explicit blocker. Existing
stack gates and approval requirements remain in force; this command does not
approve, commit, push or merge.

All commands are explicit caller-invoked interfaces. Missing telemetry is not
proof that an event did not occur, missing usage is unavailable rather than
zero, and none of these records proves semantic correctness by itself.
