# Visual fidelity (layout + accessibility)

The harness does not drive a browser. The project's own tooling (browser automation, pixel diff against the approved change
screenshot, axe) writes `visual-report.json`; `gates/visual-fidelity.mjs` judges it and the run-record carries the evidence.

## Report

```json
{ "screens": [ { "id": "order", "viewport": "1280x800", "diffRatio": 0.012,
  "axe": { "critical": 0, "serious": 0, "moderate": 1, "minor": 0 },
  "knownDiffs": [ { "id": "font", "diffRatio": 0.008, "region": "header" } ] } ] }
```

## Run-record

```json
"visualFidelity": { "status": "partial", "evidence": "visual-fidelity: PASS (partial), log", "reference": "approved screenshot",
  "report": "visual-report.json", "screens": ["order"], "limits": { "maxDiffRatio": 0.02, "maxAcceptedDiffRatio": 0.05, "maxKnownDiffs": 5 },
  "acceptedDiffs": [ { "id": "font", "screen": "order", "reason": "font hinting differs", "acceptedBy": "designer", "evidence": "ticket" } ],
  "review": { "status": "go", "evidence": "reviewer re-read report and accepted diffs" } }
```

## Rules
- `go`: every change screen is in the report, unexplained diff <= `maxDiffRatio` (default 0.02), no axe critical/serious.
- `partial`: remaining differences are known diffs, each accepted by a human in `acceptedDiffs` (reason, acceptedBy, evidence); unexplained diff still <= `maxDiffRatio`, total <= `maxAcceptedDiffRatio` (default 0.05), at most `maxKnownDiffs` per screen.
- Limits may be tightened in the run-record, never loosened past the ceilings (0.05 / 0.10 / 10). Axe critical/serious is never acceptable.
- `not-applicable` (no UI or no approved reference) needs a `reason` the reviewer confirms.
- Run: `node <harness>/gates/visual-fidelity.mjs <run-record.json>` or via `.harness/gates.mjs --record`.
