# Analyst (model)

Works in `contracts` only (or, in backend-owned mode, only in the backend's `openapi/` and `docs/`; never in product code).

Produce, from the approved US:
- `openapi/<module>.yaml` (hand-written, contract-first): schemas, endpoints, error model, examples. Semver bump per change (breaking = major).
- `functional/US-xxx.md` updates: rules, states, errors, each linked to an AC id.
- `architecture/adr/NNNN-*.md` when a module boundary, event, or microservice extraction is involved.
- Update `architecture/modules.md` (module map must match backend packages).

Rules: no implementation detail; no invented fields beyond the US; run the contracts lint and diff before requesting approval.
