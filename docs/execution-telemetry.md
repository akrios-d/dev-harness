# Execution and AI usage telemetry

The shared CLI records a run against an existing run-record and generates
private task logs, interactive dashboards, and benchmark comparisons. It does not
collect prompts, transcripts, source diffs, trace IDs, or arbitrary export attributes.
The dashboard, comparison, ZIP, Copilot span reader, task-log renderer, and
component inventory are based on the authorized Frontend Autopilot modules
described in [the provenance note](../scripts/lib/frontend-telemetry/PROVENANCE.md).

## CLI

Run commands from the consumer repository root. Replace `<harness>` with the
explicit harness checkout to use; this does not change `.harness/install.json`
or the existing `.harness/gates.mjs` launcher.

```sh
node <harness>/scripts/execution-telemetry.mjs start \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01 \
  --benchmark sample-benchmark

node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01 \
  --kind stage-start --stage implementation --activity implementation
node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01 \
  --kind agent-start --stage implementation --agent backend --activity backend-1
node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01 \
  --kind agent-end --stage implementation --agent backend --activity backend-1 --outcome complete
node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01 \
  --kind stage-end --stage implementation --activity implementation --outcome complete
node <harness>/scripts/execution-telemetry.mjs event \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01 \
  --kind run-end --outcome PASS

node <harness>/scripts/execution-telemetry.mjs import-copilot-otel \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01 \
  --file /path/to/copilot-otel.jsonl
node <harness>/scripts/execution-telemetry.mjs import-normalized \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01 \
  --file /path/to/assistant-usage.json
node <harness>/scripts/execution-telemetry.mjs report \
  --root . --record private/harness-runs/orders-flow.json --run run-2026-01-01
```

The run-record must be untracked and Git-ignored beneath `private/` (recommended:
`private/harness-runs/<change>.json`) and restrict it to mode `0600`; it contains
approval and evidence metadata even though detailed event data is separate. Move
legacy records stored outside `private/` there before passing them to this CLI.

Event kinds also include `decision`, `gate-start`, `gate-end`, `gate`,
`correction`, and `human-intervention`. Paired start/end events use a shared
`--activity` identifier and calculate elapsed milliseconds from their recorded
timestamps. `stage-start/end` require `--stage` and `--activity`; end events
require `--outcome`. `agent-start/end` additionally require `--agent`.
`gate-start/end` additionally require `--gate`; `gate` / `gate-end` require
`--status`, and `gate-end` requires `--outcome`. Corrections require an explicit
positive `--cycle`; interventions are recorded as human actions, never as
approvals. Optional `--note` is a short sanitized summary, not a prompt or
transcript. The run-record requires `repo` equal to `backend`, `frontend`, or
`contracts`. Set `change` to the exact OpenSpec change directory name before
starting. Telemetry still accepts legacy run-records identified by `us`.
Keep that value stable; start a separate run-record when switching from a
legacy US-only record to an OpenSpec change. `run-end --outcome` accepts
`PASS`, `PARTIAL`, `FAIL`, or `BLOCKED`; an omitted outcome stays unavailable.
Closing a run or recording an outcome never changes a gate or approval.

Use `--task <screen:step>` and `--attempt <n>` on `agent-start` to record a
dispatch. Supply `--brief-chars`, `--packet-chars`, and `--task-chars` together
to report measured input sizes without storing input text. An attempt greater
than one is a retry; a `correction` entry by itself is not. Use paired
`person`, `dependency`, `tool`, or `pipeline` start/end events for timed
activities. Person time takes priority over dependency, tool, QA/pipeline,
agent, and driver time when intervals overlap.

Runs live in `.harness/run/<run-id>/state.json`. Run IDs are unique
within the repository. Backend OpenSpec linkage, the change-guard baseline,
and imported usage live in separate `open-spec.json`, `change-guard.json`,
and `usage.json` files next to the state. The old
`private/harness-telemetry/` and `private/.harness/` stores are not read or
migrated. Rerun project setup to install the launcher and the new ignore
rules. Writes fail if
Git does not ignore an output, if it is tracked, or if any path component is
a symlink. Records must still match their change identity. Runs with open
activities cannot be closed. Only a pointer and run status are added to
`executionTelemetry.runs`.

## Task log, dashboards and comparisons

Use the same `--root`, `--record` and `--run` arguments as `report`, except
where noted:

| Command | Output |
| --- | --- |
| `node .harness/harness.mjs task-log [--run <id>] [--usage <file>] [--out <dir>]` | Write the schema-1 task logs. Defaults to the latest run and writes beside the state unless `--out` names an ignored directory under `.harness/` or `private/`. An explicit `--usage` file applies to that invocation; its raw contents are not copied. |
| `dashboard` | Offline `index.html`, `summary.json`, and `card.json` in the dated archive. Read the task logs, `timeline.csv`, and `metrics.zip` beside the state. Use `compare` for CLI comparisons, or the history dashboard to select runs. |
| `monitor` | Start the same interactive view for one run on a randomly scoped loopback URL. Keep the process running to receive updates; stop it with Ctrl+C. |
| `compare --against <run-id>` | Compare the selected run with a prior run. Add `--against-record <path>` for another record in the same repository, or `--format json` for structured output. |
| `compare --baseline <metrics.zip>` | Compare with an unmodified numeric export without extracting it or generating advisories. |
| `history --root .` | Rebuild run pages and index archived cards in `.harness/runs/index.html`. No `--record` or `--run` needed. |

Archive directories use `<local YYYY-MM-DD>/<HH-MM-SS>-<12-character hash>`.
Open the generated `index.html` directly; no server, external assets, or
telemetry upload are required. Offline reports still support filters, inspection,
CSV and ZIP exports, and history comparisons. Rerun the
command after recording more events or importing usage. `history` refreshes
the pages and the shared comparison picker.

The history pass rate uses only closed runs with explicit outcomes. The
median also uses scored runs. Rankings count recorded errors, retried
dispatches, and cumulative observed time. A recovered error is still an error
event. Nested wrapper and command observations can overlap and appear as
separate events; ranking times are not additive wall time.

`--benchmark` is an operator-assigned label for repeated runs of equivalent
work. Shared archive cards use the frontend's benchmark-label hash
(`HARNESS_BENCHMARK`, or the recorded label when unset). CLI `compare` also
requires matching OpenSpec repository, change and contract version for
advisories. Advisory regressions flag a recorded PASS no longer present on a compatible run,
any increase in recorded errors or retried dispatches,
or an increase of at least 20% in another shared measurement (including an
increase from a recorded zero).
An unavailable metric is never compared. Check workload and event coverage
before interpreting a delta. Different cohorts and imported ZIP baselines
can show shared numeric deltas but never trigger advisory flags.

The ZIP is byte-compatible with Frontend Autopilot: a single stored
`metrics.json` containing compact `{ "version": 1, "metrics": { ... } }`.
Readers verify the canonical bytes and reject files over 4 KiB or summaries
without a valid measurement. The key order is `wallMs`, `tokens`, `retries`,
`chars`, `waitMs`, `retryMs`, `errors`, `peak`, `retryTokens`, `fixed`. The
backend can supply all ten keys when the required measurements are recorded.
Missing measurements are omitted. Open-run wall time ends at the last recorded
event. Screen summaries group explicitly named dispatches by the part of
`--task` before the colon; they do not infer a screen from the stage.
Identifiers, outcome, benchmark, timestamps, notes, AIU, and monetary cost
are not part of the ZIP. Regenerate older backend ZIPs before importing them.

The shared CSV uses `time,kind,name,ms,status`, newest first, with CRLF row
separators and blank cells for unknown values. Paired records use the activity
start time and reported duration; run markers and private notes do not become
timeline rows. The task-log JSON uses schema `1` and the frontend names for
the header, timeline, agents, usage and timing. `report --format json`
prints the same task-log schema. Backend-only details, including normalized
AIU and tariff-based estimates, stay in private `normalized-usage.json`
and `usage.json` sidecars.

`next.mjs` records one `loop-calls.jsonl` entry when linked to an active run.
Its existing OpenSpec decision stays authoritative. The returned `action`
contains an ID and either a dispatch (role, task file, attempt and input
files) or a human wait. An unchanged pending action is repeated, not
recounted as a dispatch. Pass `--done <action-id>` to acknowledge the
return and reevaluate the decision. An acknowledgment is not gate
evidence or approval. An actual dispatch of the same task after a return
is counted as a retry. `--packet <path>` can be repeated to hand the
agent a private Markdown packet from this run's `packets/` or `context/`
directory. Character counts and packet section bytes are measured at
dispatch. To associate a measured gate result, record it before `--done`
with `event --action <action-id>` and, when recorded by the runner,
`--exit <code>`. Reports keep the gate label and failure classification,
not raw output or diagnosis text.

Setup installs Copilot subagent start/stop hooks. They record role and time
with a hashed correlation key, not the raw IDs or hook payload. A unique
matching hook interval takes precedence over dispatch-to-return time.
If multiple runs are open, set `HARNESS_RUN_ID` to select one for hooks.
For scoped Copilot read tools, launch the worker with `HARNESS_RUN_ID`
and `HARNESS_TASK_ACTION`. The read hook rejects outside-project paths
and symlink targets and refuses stale action IDs. It does not mediate shell
commands or grant access to external files.
Compatible executors may also provide dispatch and decision entries in that
file. Task files under `tasks/` use `<screen>.<step>.<attempt>.md` and may
name a brief under `briefs/`; dispatch `read` entries may name files under
that run's `packets/` or `context/`. Only measurements and allowlisted
classifications are projected: the text of tasks, briefs, packets, and
failure reasons is never copied into telemetry. When supplied by the
executor, `driver.rounds` contributes visual-round counts and redacted item
labels. For a native correction dispatch, pass `--visual-report <path>` at
dispatch and again with `--done`. The ignored JSON must contain
`referenceSha256` and `screens`, each with a unique `id`, `viewport`, and
explicit `majorDiffs` and `axeViolations` arrays of stable finding IDs.
The comparison requires the same reference, screens and viewports. It
records fixed, added and remaining findings, without treating a
measurement as approval. `.harness/catalog.json` and
`.harness/specs/<screen>/spec.json` contribute aggregate component
categories, never component selectors. The backend does not create
screenshots or run a browser comparison. A correction round measures
only the before/after reports supplied by the project tooling.
Missing evidence remains unavailable; no telemetry data grants
approval. The files remain private (`0600`, directories `0700`); review
before sharing.

Task logs attribute changed project files to matching per-task locks in
`.harness/scope.d/<change>.<step>`. A lock is a JSON object with `role`,
`id`, `step`, and a `writes` array of repository-relative patterns. Exclusions
(`!` patterns) win. Without a task lock, the log does not attribute any
files to that agent; it does not infer ownership from the change-wide
OpenSpec scope. These locks are evidence, not write authorization.

Run `node scripts/check-telemetry-parity.mjs <frontend-checkout>` to compare
both complete and incomplete synthetic runs. The check compares all seven
artifacts, ignoring only the task-log generation timestamp, and exits
nonzero on differences. Task logs report the real harness version and
installed skills, so those fields can differ. The dashboard retains Dev
Harness branding and an offline content security policy.

## Usage and cost semantics

The task log, dashboard and monitor read the Copilot file exporter at
`.harness/copilot-otel.jsonl` if there is no explicit usage import or
per-run Devin OTLP log. Keep the exporter file local: it is an input and
may contain fields the harness does not retain in its reports.
Normalized imports and operator-supplied tariffs are private diagnostics;
they do not add usage or prices to shared artifacts. Shared token tables
sum reported counters as the frontend does. The ZIP still omits the total
tokens when request coverage is incomplete. Retry counts, input characters,
wait durations and retry durations describe observations, even for open runs.

To receive Devin OTLP/HTTP JSON logs, set `HARNESS_DEVIN_SESSIONS` to the
comma-separated session IDs and run
`node .harness/harness.mjs devin-collector --run <id>`. Point the local
exporter at `http://127.0.0.1:4318/v1/logs`. The receiver accepts selected
`api_request` events and keeps only counters, times and hashed request IDs
in the run's `devin-usage.jsonl`.

Driver calls sample Devin's local read-only SQLite session counters when
they can bind to a session in the project (or one explicitly selected).
Only hashed IDs and ACU/credit counters are retained. Deltas cover the
sampled window, not necessarily the complete run. Ambiguous sessions,
missing samples and counter resets do not produce a delta. Driver calls
also recover completed local model requests by cursor, retaining measured
token counts and hashed request IDs. For an open run, the loopback monitor
checks for newer Devin samples every five seconds. Live samples update the
preview without writing to the run or its archive.

`import-copilot-otel` reads OTLP JSON (`resourceSpans`) or JSON-lines spans and
keeps model, timestamp, agent label, explicit `gen_ai.usage.*` counters, and
allowlisted `harness.context.tokens`, `harness.context.fixed_tokens`, and
`harness.context.limit` measurements. Import requires one closed run window. Spans outside it are
ignored. The native parser filters spans tagged for other runs, deduplicates
spans within the run, and retains sanitized operation timing and parent
indices without keeping trace identifiers. A call gets a stage, gate or agent only when exactly one matching
recorded interval covers its timestamp; overlapping intervals remain
unassigned, even with the same label. An explicitly reported agent label can
be used when there is no active agent interval. No role, stage, prompt, or token
count is otherwise inferred.

An unreported metric is JSON `null` and prints as `unavailable`; an explicitly
reported zero remains `0`. If any call lacks a metric, that metric's aggregate
is unavailable rather than an incomplete sum. A run with no matching model
calls has `tokens.available: false` in the task log. The
separate `importedCallCount: 0` says only that this import contained no
in-window call records; it is not a measured platform call count. Reports label
these fields explicitly. Shared reports break usage down by agent.
Unassigned calls remain visible separately. An agent without attributable
calls has unavailable usage, not zero, and an attributed subtotal covers only
those imported calls, not necessarily all the agent's work.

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

## Local activity and Devin usage

`start` returns an `activityFile` path. Set `HARNESS_ACTIVITY` to that path
(relative to the consumer repository, or absolute inside it) when running
`scripts/next.mjs`, `gates/run.mjs` or a generated `.harness/gates.mjs` wrapper.
The opt-in observer appends JSONL start/end records for driver and gate-runner
calls and gate subprocesses. It keeps only labels, an observation ID, times
and status, never argv, stdout, diagnostics or prompts. A sink error goes to
stderr without changing the command's exit code. Missing or unfinished
observations are not inferred to have passed.

`import-devin-local` is an optional alternative to the Copilot imports.
Use a Node version with `node:sqlite`, set `HARNESS_DEVIN_DB` to a trusted local
Devin CLI database and `HARNESS_DEVIN_SESSION` to one explicit session, then
pass the same `--root`, `--record` and `--run` arguments. The adapter opens the
database read-only and selects only recognized request metadata from the
closed run window. It hashes request keys for in-memory deduplication; neither
the hashes nor the raw session/request IDs, database path, titles or messages
are written into telemetry. Missing counters stay unavailable. This relies on
the Devin CLI `message_nodes` schema; unsupported schemas fail explicitly.
It does not infer or meter ACU from tokens or lifetime session totals. AIU,
ACU and an explicit tariff-based currency estimate are distinct quantities.
Keep unrelated work out of the selected session. Each run accepts only one
usage import, regardless of source, to avoid double counting.

## Limits

The observer does not hook Copilot or Devin sessions automatically. The caller
still records semantic run, stage, agent, gate, decision, correction and
intervention events; absence is not evidence that no event occurred.
Copilot exports can omit model or token fields, and the importer cannot verify
that an export belongs to the intended human session beyond the explicit run
time window. Check provenance before importing. A report is an audit aid, not
approval, a gate result, or a substitute for review.
