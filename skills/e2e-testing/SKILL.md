---
name: e2e-testing
description: "Apply this skill when writing, running, or debugging browser end-to-end tests (Playwright or similar) or manually verifying a UI flow in a real browser. Triggers: 'e2e', 'Playwright', 'run the browser tests', 'test it in the browser', flaky UI tests, login in tests, test evidence/screenshots. Enforces: install dependencies in fresh worktrees first, never run two browser suites in parallel against the same output folder, keep evidence per run, test against the right environment, handle login/MFA/captcha honestly, and report exactly what was run and what was not."
---

# E2E Testing (browser)

Rules for running and writing end-to-end tests without fooling yourself or colliding with
other runs. Pairs with **coding-guidelines** (verify before claiming success).

## 1. Prepare the environment

- A fresh checkout or git worktree has no dependencies. Install them (`npm ci`) and, if
  needed, the browsers (`npx playwright install`) before running anything.
- Know which environment you hit (local, dev, QA) and confirm it is reachable: curl the
  base URL and one API endpoint first. VPN-only environments fail with timeouts that look
  like test failures.
- Start local services in the documented order and wait until each answers (health
  endpoint) instead of sleeping.

## 2. One run at a time

- Don't run two Playwright executions in parallel on the same machine/config: they fight
  over ports, the output folder (`test-results/`, `evidence/`) and shared test data.
- Runs usually **overwrite** the evidence folder. Copy or zip the evidence you want to
  keep before the next run.
- Run the smallest scope that proves the change (`-g "TEST-ID"` or one file), then widen.

## 3. Login, MFA and captchas

- Prefer a dedicated test account with a password for automated runs, or reuse a saved
  session (`storageState`) created once by hand.
- Headless automation cannot pass a captcha or MFA. If the identity provider requires
  them, log in manually in a visible browser once, save the session, and say so.
- Never paste real credentials into chat, tests, or committed config. If one was
  exposed, tell the user to rotate it.

## 4. Writing stable tests

- Select by role, label or test id, not by CSS position or text that translators may change.
- Wait for conditions (`expect(...).toBeVisible()`, network idle on a specific response),
  never fixed sleeps.
- Each test creates (or finds) its own data and doesn't depend on test order.
- Capture a screenshot at the steps that prove the behavior, with a name that includes the
  test id, so the evidence is reviewable.
- Assert the outcome the user cares about (what is shown, what is saved), not only that
  the page didn't crash.

## 5. Reporting

Always state: environment, command run, number passed/failed/skipped, and the failures
with the first useful error line. Separate **failures caused by the change** from
**environment or data problems** and from **tests that were not run**. If a flow needs a
real external system you couldn't reach, say it is unverified rather than inferring it
works.
