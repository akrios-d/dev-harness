# Execution and AI usage telemetry

The shared CLI records a run against an existing run-record. It is platform-neutral
except for the optional Copilot OpenTelemetry import adapter. It does not collect
prompts, transcripts, source diffs, trace IDs, or arbitrary export attributes.

## CLI

Run commands from the consumer repository root. Replace `<harness>` with the
explicit harness checkout to use; this does not change `.harness/install.json`
or the existing `.harness/gates.mjs` launcher.

```sh
node <harness>/scripts/execution-telemetry.mjs start \
  --root . --record private/harness-runs/US-001.json --run run-2026-01-01

node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/US-001.json --run run-2026-01-01 \
  --kind stage-start --stage implementation --activity implementation
node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/US-001.json --run run-2026-01-01 \
  --kind agent-start --stage implementation --agent backend --activity backend-1
node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/US-001.json --run run-2026-01-01 \
  --kind agent-end --stage implementation --agent backend --activity backend-1 --outcome complete
node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/US-001.json --run run-2026-01-01 \
  --kind stage-end --stage implementation --activity implementation --outcome complete
node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/US-001.json --run run-2026-01-01 --kind run-end

node <harness>/scripts/execution-telemetry.mjs import-copilot-otel \
  --root . --record private/harness-runs/US-001.json --run run-2026-01-01 \
  --file /path/to/copilot-otel.jsonl
node <harness>/scripts/execution-telemetry.mjs import-normalized \
  --root . --record private/harness-runs/US-001.json --run run-2026-01-01 \
  --file /path/to/assistant-usage.json
node <harness>/scripts/execution-telemetry.mjs report \
  --root . --record private/harness-runs/US-001.json --run run-2026-01-01
```

Keep the run-record Git-ignored beneath `private/` (recommended:
`private/harness-runs/<US-id>.json`) and restrict it to mode `0600`; it contains
approval and evidence metadata even though detailed event data is separate.

Event kinds also include `decision`, `gate-start`, `gate-end`, `gate`,
`correction`, and `human-intervention`. Paired start/end events use a shared
`--activity` identifier and calculate elapsed milliseconds from their recorded
timestamps. `stage-start/end` require `--stage` and `--activity`; end events
require `--outcome`. `agent-start/end` additionally require `--agent`.
`gate-start/end` additionally require `--gate`; `gate` / `gate-end` require
`--status`, and `gate-end` requires `--outcome`. Corrections require an explicit
positive `--cycle`; interventions are recorded as human actions, never as
approvals. Optional `--note` is a short sanitized summary, not a prompt or
transcript. The run-record requires `us` in `US-*` form and `repo` equal to
`backend`, `frontend`, or `contracts`.

The telemetry JSON is created only under
`private/harness-telemetry/<US>/<run-id>.json`. Writes fail if Git does not
ignore that path, if a path component is a symlink, if the record identity
changes, or if the run has invalid/open activities. Only a pointer and run
status are added to `executionTelemetry.runs` in the run-record; token/model
details and event summaries remain in ignored storage. The existing project
wrappers are not rewritten to point at another harness checkout.

## Usage and cost semantics

`import-copilot-otel` reads OTLP JSON (`resourceSpans`) or JSON-lines spans and
keeps only model, timestamp, agent name and explicit `gen_ai.usage.*` counters.
Import requires one closed `run-start` / `run-end` window. Spans outside it are
ignored. A call gets a stage, gate or agent only when exactly one matching
recorded interval covers its timestamp; ambiguous or missing context remains
unassigned. No role, stage, prompt, or token count is inferred.

An unreported metric is JSON `null` and prints as `unavailable`; an explicitly
reported zero remains `0`. If any call lacks a metric, that metric's aggregate
is unavailable rather than an incomplete sum. A run with no matching model
calls has `usage.status: unavailable` and `reportedCallCount: null`. The
separate `importedCallCount: 0` says only that this import contained no
in-window call records; it is not a measured platform call count. Reports label
these fields explicitly, and missing stage/gate associations remain unavailable.

`import-normalized` accepts one JSON/JSONL `assistant_usage_events` export in
the normalized shape `{event_id, session_id, model, input_tokens, output_tokens,
cache_read_tokens, cache_write_tokens, reasoning_tokens, duration_ms,
created_at, total_nano_aiu}`. It rejects mixed sessions and duplicate event IDs,
filters records to the closed run window, and does not persist event or session
IDs. `total_nano_aiu` is reported as an AIU quantity, never currency. Token
counters—including reported zero values—remain separate; the importer does not
reconstruct or add cache tokens to the platform's input count. No matching
records means unavailable metrics, not zero consumption.

Cost is unavailable unless an operator supplies a tariff JSON file with explicit
currency, effective date, input/output rates, and a description of their billing
basis:

```json
{
  "currency": "USD",
  "effectiveDate": "2026-01-01",
  "basis": "Reported input/output token counters",
  "inputPerMillion": 1.5,
  "outputPerMillion": 5
}
```

The estimate uses only reported input/output counters and the stated rates.
Cache and reasoning counters remain informational and are not independently
priced by this formula. The tariff file path is not stored. This is an estimate,
not a provider invoice or a claim that the rate applies outside its explicit
effective date and stated basis.

## Limits

The harness has no automatic Copilot session hooks in these consumers. Run,
stage, agent, gate, decision, correction, and intervention events must be
recorded by the caller; a missing event is not evidence that no event occurred.
Copilot exports can omit model or token fields, and the importer cannot verify
that an export belongs to the intended human session beyond the explicit run
time window. Check provenance before importing. A report is an audit aid, not
approval, a gate result, or a substitute for review.
