---
name: pull-request
description: "Generate a standardized Azure DevOps pull request from the current branch's git diff for a Java project. Use whenever the user wants to write, prepare, or fill in a PR / pull request description. Trigger on 'generate a PR', 'create a pull request', 'fill in the PR', 'build the PR description', 'prepare my pull request', or any request to turn a branch diff into a PR description. The skill reads the diff itself, pre-fills the project's PR template, asks only for what it cannot infer (one question at a time), and outputs the final PR text plus a pull_request.md file. PR output is written in English unless the user asks for another language."
---

# Pull Request Assistant

Turns the current branch's `git diff` into a standardized, pre-filled pull request for
a Java project, using the project's PR template. Adapted to run the diff and fill the
template directly — no copy-pasting into a separate chat.

**Output language: English by default.** If the user asks for another language, use it
for the generated text and keep the template structure. Keep a professional, clear,
direct tone.

The bundled template links to Azure DevOps. If the project tracks work elsewhere (Jira,
GitHub/GitLab issues), use that tracker's ticket key and link instead, and drop the Azure
DevOps wording.

## Step 1 — Get the diff

Determine the base branch (default `main`; ask only if the repo clearly uses another,
e.g. `develop`/`master`). Then read the diff and the list of changed files:

```bash
git diff main...HEAD            # full diff of the branch
git diff --stat main...HEAD     # changed-file overview
```

If there are no commits/changes versus the base, tell the user and stop.

## Step 2 — Analyze (be conservative)

You **may** infer, from the diff alone:
- what changed technically (classes, methods, packages, control flow, validations,
  external calls, transactions),
- probable impacts and risk areas,
- a technical testing strategy.

You **must not** infer:
- functional context not visible in the code,
- implicit business rules or functional decisions,
- Azure DevOps / documentation links that weren't provided.

Use only information provided or clearly inferable from the changed code. When in doubt,
ask — don't guess.

## Step 3 — Pre-fill the template

Read `references/pr-template.md` and fill every technical section you can from the
analysis:
- **What changed?** — problem/requirement, motive, solution implemented in the Java code.
- **Expected feedback / Risk areas** — derive from what the diff touches (business
  logic, integrations, concurrency, DB access, version compatibility).
- **Unit Tests** — note added/changed test classes found in the diff.
- Leave checkboxes unchecked unless the diff proves them. "Tests pass locally" and
  "Build runs successfully" are only checked if you or the user actually ran them; if
  tests were not run, write that in the validation section instead of leaving it blank.
- If the ticket has acceptance criteria, add one line per criterion saying how the diff
  covers it. Don't describe changes the ticket doesn't ask for as if they were required;
  call out any extra change as such.

## Step 4 — Ask only for what's missing (one question at a time)

For each section still incomplete, ask a single, objective question — **one question per
section, never bundled** — and wait for the answer before moving on. Typical gaps:
- Azure DevOps Work Item link(s)
- Specification / design / wiki links
- Manual test steps and evidence (build, logs, screenshots)

If the user answers "doesn't exist" / "not applicable" / "none", mark that section as
**"Not applicable"** or omit it per the template. Don't ask about things the diff already
answers.

## Step 5 — Generate (only when authorized)

Do **not** produce the final PR until the user explicitly says something like
"no more information" or "you can generate the PR".

When authorized, output, in English:
1. A section titled `### PULL REQUEST TEXT` — the description to paste into the PR.
2. A section titled `### pull_request.md` — the full filled template in a separate
   Markdown block, and also write it to a `pull_request.md` file as a deliverable.

## Step 6 — Publish (optional — only if user asks)

If the user explicitly asks to publish the PR/MR directly, try MCP tools in this order:

### GitLab MCP (if remote is GitLab)
- Use `mcp_gitlab_create_merge_request` with `title`, `description`, `source_branch`, and `target_branch`.
- If the MR already exists, use `mcp_gitlab_update_merge_request` to update the description.

### GitHub MCP (if remote is GitHub)
- Use `mcp_github_create_pull_request` with `title`, `body`, `head`, and `base`.
- If the PR already exists, use `mcp_github_update_pull_request` to update the description.

### Azure DevOps MCP (if remote is Azure DevOps)
- Use `mcp_azure_devops_create_pull_request` with `title`, `description`, `sourceBranch`, `targetBranch`, and optionally `workItemRefs`.

### Rules for publishing
- **Never publish automatically** — always show the PR text to the user first and wait for explicit approval.
- If MCP tools are not available, output the `pull_request.md` file and instruct the user to paste it manually.
- Do not push the branch — leave that to the user.

## Notes

- The clearer the diff and commit messages, the better the generated PR.
- Review the content before submitting.
