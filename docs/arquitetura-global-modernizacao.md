# Global harness architecture

This document describes a reusable architecture for governing software-change
workflows with the harness. It distinguishes mechanisms present in this
repository from project-specific policies and decisions that must be supplied
before adopting the workflow elsewhere. It makes no claim that a particular
consumer repository, deployment, or end-to-end rollout has been validated.

## 1. Purpose and boundaries

The harness coordinates workflow state, task context, evidence, deterministic
checks, human decisions, and execution records. It can help ensure that work
does not advance while required evidence or approvals are missing or stale.

The harness is not the application being modernized, a deployment platform, or
a substitute for domain expertise. It does not infer approval from a score or
green status, and its records alone do not prove semantic correctness.

## 2. Logical architecture

```mermaid
flowchart LR
    P["People: authors, reviewers, decision-makers"]
    S["Approved sources and task requirements"]
    subgraph H["Harness"]
        D["Workflow driver"]
        R["Run record and evidence references"]
        C["Approved task context"]
        G["Configured gates and change-scope checks"]
        T["Execution and usage telemetry"]
    end
    X["Consumer repositories and tools"]
    O["Reviewable results, reports, and handoff"]
    S --> R
    P --> D
    D --> R
    D --> C
    D --> G
    C --> X
    X --> G
    G --> R
    D --> T
    R --> O
    T --> O
    P --> O
```

This is a logical view, not a deployed infrastructure diagram. The caller
invokes the harness interfaces explicitly; the diagram does not imply
automatically installed hooks or integrations.

## 3. Governed lifecycle

1. **Identify the task and sources.** Record the task, repository/profile, and
   explicitly linked source material. Keep assumptions and proposals distinct
   from approved facts.
2. **Assess readiness.** Evaluate a checklist against current, linked evidence.
   Resolve critical gaps and contradictions; a score does not override a
   mandatory blocker.
3. **Approve scope and prerequisites.** Record the relevant human decisions
   against the exact task or contract revision they authorize.
4. **Prepare context and baseline.** Build a private reference manifest for
   approved inputs and capture the change-scope baseline before implementation.
5. **Implement and verify.** Run the checks configured for the consumer
   profile. Attach current evidence to the run record; stale or missing proof
   must not count as a pass.
6. **Review and decide.** Use an independent review context where required.
   Escalate unresolved findings or exhausted correction attempts for a human
   decision.
7. **Approve delivery and hand off.** Record the actual human decision and
   provide results, limitations, and outstanding gaps. A completed component
   does not establish that a larger system or workflow is fully validated.

The driver reports the next step or a blocker. It does not itself approve,
commit, publish, or merge changes.

## 4. Shared mechanisms and consumer profiles

The repository contains shared mechanisms for workflow decisions, evidence
verification, readiness scoring, task-context manifests, change-scope checks,
bounded correction, and telemetry. Their inputs and status are represented in
the run record.

Policies that depend on a consumer remain profile-specific: task format,
repository roles, contract lifecycle, gate selection, security and privacy
requirements, approval authorities, and evidence expected from tools. The
current driver and run-record include a `US` task identifier and
`backend`/`frontend`/`contracts` repository categories, along with checks tied
to those categories. Those assumptions are not universal harness guarantees.
Reuse in another domain or technology requires an explicit profile and
validation of its gates and data model; this document does not claim that such
an adapter already exists.

## 5. Readiness and evidence

The built-in readiness rubric uses weighted criteria for acceptance criteria,
rules and validation, contract and data, objective and scope, states and
errors, and dependencies and non-functional requirements. Its current weights
and thresholds are implementation defaults, not calibrated universal values.
The score is deterministic, but the quality of source classification still
requires appropriate review.

Evidence records identify artifacts and subjects so the harness can verify
their current content and relationship to a task or decision. Approvals must
refer to the revision they approve; a status flag or free-form statement alone
is insufficient. Review findings need verifiable proof, explicit unresolved
gaps, or resolution evidence as applicable.

## 6. Context, privacy, and change scope

Approved task context is prepared as a manifest of repository, path, hash,
approval, and reference information; source contents are not copied into that
manifest. Private records and telemetry are written only to ignored private
storage, with path and symlink checks and restricted permissions implemented
by the relevant helpers.

The change guard compares the recorded baseline with current repository state,
including untracked files. Unexpected changes block advancement for review;
the guard preserves files rather than reverting them. Scope rules and the
appropriate response to an unexpected change must be defined for each
consumer.

## 7. Execution telemetry and limits

Telemetry records caller-supplied run, stage, agent, gate, decision, correction,
and human-intervention events. Optional importers accept supported usage-export
formats. The harness does not infer missing events or usage: unavailable data
is kept distinct from a measured zero. Ambiguous attribution is left
unassigned, and cost estimates require an explicit tariff basis.

These records support operational review; they are not approvals, gate results,
or proof of productivity or quality. Data provenance, retention, access, and
sanitization must be reviewed before using telemetry in another environment.

## 8. Adoption and validation

Before adopting this architecture for a consumer, define its task and source
formats, roles and approval authority, applicable gates, evidence requirements,
privacy constraints, and telemetry policy. Exercise both permitted and blocked
transitions against that profile, verify that stale evidence is rejected, and
calibrate any scoring thresholds with appropriate real-world review. Do not
describe adoption or end-to-end validation as complete until that work has
actually been performed.

## References

- [Governed workflow interfaces](governed-workflow.md)
- [Execution and AI usage telemetry](execution-telemetry.md)
- `scripts/lib/driver.mjs`
- `scripts/lib/readiness-score.mjs`
- `scripts/lib/task-context.mjs`
- `scripts/lib/change-guard.mjs`
- `scripts/lib/execution-telemetry.mjs`
- `core/templates/run-record.json`
