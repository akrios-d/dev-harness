---
name: security-guidelines
description: "Apply this skill on any security-relevant code change, in any language or stack. Triggers: handling external/user input, error handling and responses, secrets and configuration, outbound network/API calls, logging, authentication/authorization, or dependency management. Enforces universal principles: validate and sanitize input at the boundary; never expose internal details or stack traces to callers; keep secrets out of source control; set explicit timeouts on outbound calls; never log secrets or PII; apply least privilege; and scan dependencies for known vulnerabilities. For stack-specific mechanics (e.g. Spring), use the matching stack security skill alongside this one."
---

# Security Guidelines (language-agnostic)

Universal security principles that apply to any repository, language, or framework. For
stack-specific mechanisms (annotations, config files, HTTP clients, build tooling), use the
relevant stack security skill (e.g. `spring-boot-security`) on top of these.

## 1. Validate input at the boundary

- Validate and sanitize **every** external input (request params, bodies, headers,
  uploaded files, message payloads) before any logic uses it.
- Enforce type, length, range, and format. Reject by default; allow-list, don't deny-list.
- Never trust the client. Re-check on the server even if the UI already validated.

## 2. Don't leak internals in errors

- Never return stack traces, exception messages, SQL, or internal identifiers to callers.
- Log the detail internally; return a clean, generic message and an appropriate status code.
- Map upstream/dependency failures to meaningful statuses — don't blanket everything as 500.

## 3. Keep secrets out of source

- No credentials, tokens, or keys in source or committed config.
- Use environment variables or a secrets manager; reference them by name.
- Ensure `.gitignore` covers local secret files (`.env`, key files, etc.).
- Check config that is easy to forget: Helm/Kubernetes values, CI variables, Docker
  files, test fixtures. A secret in a versioned `values-*.yaml` is a leaked secret.
- If a secret was committed, pasted into a chat/ticket, or printed in a log, treat it as
  compromised: **rotate it** and move it to a secrets manager. Removing it from the
  latest commit is not enough, because history keeps it.

## 4. Set timeouts and limits on outbound calls

- Every outbound network/API/DB call needs explicit connect and read timeouts — a slow
  dependency must not exhaust threads/connections.
- Consider retries with backoff and circuit-breaking where a dependency can fail.

## 5. Logging

- **Never log** passwords, tokens, secrets, full query results, or PII (names, emails, tax
  IDs, etc.).
- Log with enough context to debug (IDs, the operation, status) at the right level.
- Don't run `DEBUG`/verbose logging in production.

## 6. Authentication & authorization

- Confirm where authn/authz is enforced; don't assume an upstream layer covers it.
- Apply least privilege to credentials, tokens, DB users, and service accounts.
- For OAuth2/OIDC logins, use the authorization-code flow on the server side and keep
  client secrets out of the browser. Use PKCE where the identity provider supports it, and
  verify support before relying on it: some providers reject or mishandle PKCE
  parameters, which shows up as a generic `invalid_request`/`invalid_grant` at the token
  endpoint. Make PKCE configurable per environment rather than hard-coded.
- Different environments may use different identity providers. Keep issuer, client ID,
  secret and redirect URI in per-environment config and test each one.

## 7. Dependencies

- Scan dependencies (including transitive) for known CVEs regularly.
- Flag and address High/Critical vulnerabilities — don't silently accept them.
