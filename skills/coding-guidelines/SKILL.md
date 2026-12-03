---
name: coding-guidelines
description: "Apply this skill on any non-trivial coding task to reduce common LLM coding mistakes. Triggers: implementing a feature, fixing a bug, refactoring, or editing existing code in any language. Enforces: think before coding (state assumptions, surface tradeoffs, ask when unclear), simplicity first (minimum code, no speculative abstractions), surgical changes (touch only what the request requires, match existing style, don't refactor unrelated code), and goal-driven execution (turn the task into verifiable success criteria and loop until they pass), verify before claiming success (never report untested work as passing), cover every acceptance criterion of the ticket, and answer questions without editing. Biases toward caution over speed; use judgment on trivial tasks."
---

# Coding Guidelines

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

## 5. Verify Before You Claim

**Never report "done" or "passing" for something you did not actually check.**

- Run the project's real checks (tests, build, lint) for the code you touched. A fresh
  checkout or worktree often has no dependencies installed — install them first
  (`npm ci`, `mvn -o`, `pip install -r ...`) instead of skipping the tests.
- If you could not run something, say so explicitly and say why ("tests not run: `vitest`
  not installed"). Never present a weak check (`git diff --check`, a type-only compile,
  reading the code) as if it were a test result.
- Report what was verified, what was not, and what still needs a manual check (e.g. the
  UI flow in a browser).

## 6. Cover the Whole Requirement

When the task comes from a ticket or spec, list every acceptance criterion (each row of a
table, each bullet) and map it to a change or a test **before** you finish.

- A criterion that needs no change (already correct) still gets a line saying so.
- Don't implement only the first or most obvious criterion.
- Don't widen the scope beyond the criteria: if a nearby fix seems useful, mention it
  instead of bundling it.

## 7. Questions Get Answers, Not Edits

If the user asks a question ("is this right?", "why did we change this?"), answer it
first, with evidence. Don't change files, commit, or push unless asked. If the answer
suggests a change, propose it and wait.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, clarifying questions come before implementation rather than after mistakes, and every "done" is backed by a check that was actually run.