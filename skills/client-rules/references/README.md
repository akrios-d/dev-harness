# Client rules: references

Put the client's own best-practice documents here, one Markdown file per document. The harness ships none: this folder is
filled in each project (or from a private source), never in the harness itself.

Each document starts with front matter:

```
---
title: Short document title
applies-to: frontend, reviewer      # frontend | backend | contracts | reviewer | all
source: where the document came from
date: 2026-01-31
---
```

`README.md` is ignored. Without other files there are no client rules and nothing is checked against them.
Documents must not contain secrets or internal hosts; the `sensitive-data` gate still scans this folder.
