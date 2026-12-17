# Design System lookup

The harness bundles no Design System. The project chooses the UI package in a decision (`ds-package`, for example
`@demo/ui`), records it as `designSystem.package` in the run-record and installs it. Without a configured package the
frontend uses neutral components and no brand tokens.

## Before building a component

```bash
node <harness>/scripts/ds-lookup.mjs --screens <screens.json> --record <run-record.json> [--write]
node <harness>/scripts/ds-lookup.mjs --screens <screens.json> --package @demo/ui --catalog <catalog.json>
```

The catalog is read offline from `node_modules/<ds-package>/catalog.json` (or `--catalog`):

```json
{ "components": [ { "name": "button", "selector": "button[demo-button]", "class": "DemoButtonComponent",
  "inputs": [ { "name": "variant", "values": ["primary", "ghost"] }, { "name": "label", "required": true } ],
  "deprecated": false } ] }
```

`screens.json` lists, per screen of the change, the pieces it needs (`name`, optional `selector`, `inputs`, `variant`;
`build: true` for something you intend to build; `notInDs` with the reason; `designDecision` with an open question):

```json
{ "screens": [ { "id": "order", "pieces": [ { "name": "button", "inputs": ["label"], "variant": "primary" },
  { "name": "timeline", "notInDs": "no timeline in the package" }, { "name": "hero", "designDecision": "which illustration?" } ] } ] }
```

Output per screen: **provided** by the Design System, **already in the project** (selectors found under `src/`), **to build**,
and **pending** a design decision. It fails (exit 2) on unknown or missing required inputs, unknown variants, and on building
something the package already provides unless `notInDs` explains why; deprecated components are warnings. `--write` stores
`ds-gaps.json` and `ds-gaps.md` beside the screens file. Record the lookup under `designSystem.lookup`; pending design questions
go to a human (list them in `designSystem.pendingDecisions`), never decided by the agent.

Real package, client and product names never appear in the harness; use fictitious ones in examples.
