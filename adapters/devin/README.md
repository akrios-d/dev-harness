# Devin adapter

Do not assume sub-agents, MCP or `SKILL.md` support. Use a single start prompt plus markdown files.

Start prompt:

```
Read harness POLICY.md and core/briefs/lead.md. Work on <change> in this repo only.
Run readiness first; stop on no-go. Pin to contract version X.Y.Z.
Run `node .harness/gates.mjs` before reporting. Do not commit, push or merge.
Write the run-record and a Jira update text (level 1).
```

Status: unvalidated; confirm capabilities in a pilot (see `docs/PLAN.md`).

For optional read-only local token reporting, see [execution telemetry](../../docs/execution-telemetry.md#local-activity-and-devin-usage).
