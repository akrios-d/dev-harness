---
name: auth-bff-cookie
description: Add authentication to the Boot 4 backend as a BFF with OAuth2 login and a session cookie, so the Angular app never handles tokens.
---

# Auth as BFF (session cookie)

- Spring Security OAuth2 client (`oauth2Login`) with a server-side session; tokens stay on the server.
- Cookie: `HttpOnly`, `Secure`, `SameSite=Lax` (or `Strict`), explicit session timeout. Cookie-based CSRF (`CookieCsrfTokenRepository.withHttpOnlyFalse()`) so Angular can echo `X-XSRF-TOKEN`.
- Return 401 for API calls without a session (no redirect to HTML); a login endpoint starts the flow.
- Behind a proxy set `server.forward-headers-strategy=framework` so redirect URIs use the public scheme and host.
- PKCE and provider settings configurable per environment (some IdPs reject unexpected PKCE params); log at DEBUG temporarily when the IdP returns `invalid_request`.
- Never commit client secrets; load them from the environment or a secret store, and rotate any that were exposed.
- Keep the OpenAPI `cookieAuth` scheme in backend `openapi/` (or the alternative `contracts` repo) in sync with the behaviour.
- Test: unauthenticated 401, authenticated 200, CSRF required on mutating requests.
