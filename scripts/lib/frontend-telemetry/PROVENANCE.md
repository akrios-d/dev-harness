# Frontend Autopilot telemetry

Source: Frontend Autopilot, revision `2404e1dbba2344a2c67093c572775e83a36cad10`.
These modules are used with authorization from the copyright holder, as
confirmed by the requesting user. The original notice is in [LICENSE.md].

The dashboard branding and storage integration are adapted for Dev Harness.
The local OTLP receiver, Devin counter sampling and subagent event collection
are adapted from `scripts/devin-collector.mjs`, `scripts/lib/devin-usage.mjs`
and `guardrails/scripts/lib/agent-events.mjs` at the same revision.
Dispatch input accounting uses the packet sections from `scripts/lib/task-log.mjs`.
Task-log write attribution follows that module's lock matching and uses the
backend's private Git baseline to filter unchanged files.
The OpenSpec dispatcher, project read scope and visual measurement input are
backend integrations; they do not include the source project's workflow or assets.
The source checkout, client files, and client branding are not bundled.

[LICENSE.md]: ./LICENSE.md
