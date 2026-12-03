# Working on the harness

- English only. No client-specific material.
- No automatic commits or pushes; commit only when asked.
- Gates are scripts in `gates/`, dependency-free Node (ESM). Each has a test under `gates/test/`.
- Keep core briefs tool-neutral; tool specifics go in `adapters/`.
- Run `node --test gates/test` before finishing.
