---
name: architecture-doc
description: "Write or update an architecture document (overview, ADR, functional design) in the contracts repo, as Markdown with Mermaid diagrams. Use when asked for an architecture document, C4 diagram, sequence diagram, ADR, or functional design. Pairs with requirements-doc (interview first when requirements are missing)."
---

# Architecture document

1. Read `architecture/modules.md`, the OpenAPI files, existing ADRs and the US. Do not invent facts: mark gaps as `ASSUMPTION:`.
2. If requirements are missing, run the `requirements-doc` interview first.
3. Start from `core/templates/architecture-doc.md` (or the client's model if one exists). Fill every section or write "n/a" with a reason.
4. Diagrams: Mermaid only (C4Context/flowchart for structure, sequenceDiagram for flows). Keep them small; one idea per diagram.
5. One ADR per significant decision (`architecture/adr/NNNN-title.md`: status, context, decision, consequences). Microservice extraction needs a real reason (scale, deploy cadence, team ownership).
6. Keep `modules.md` in sync with the backend packages.
7. List open questions and risks at the end. A human approves before merge.
8. Export to Word or PDF only on request, from the Markdown (for example pandoc).
