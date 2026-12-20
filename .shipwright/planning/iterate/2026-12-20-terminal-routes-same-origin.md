# Iterate Spec: writes from a foreign web page are refused

- **Run:** iterate-2026-12-20-terminal-routes-same-origin
- **Type:** bug (security) · **Complexity:** small (code review is mandatory: the change is one middleware in front of every API write) · **Spec impact:** MODIFY FR-01.31 (network access profile)
- **Status:** in progress

## Problem and root cause

A web page of another site, open in the operator's browser, can change state in the WebUI. Found on `POST /api/terminal/:taskId/close` (it ends a task's terminal session); the cause is general.

Root cause: the server's only cross-origin defence is the CORS middleware (`server/src/index.ts`). CORS decides who may READ an answer and blocks requests that need a preflight. A "simple" request needs none: a `POST` without a body, with a `text/plain` body or with a form/multipart body is sent by the browser and reaches the handler. The handlers do not look at the caller: the five terminal writes (`close`, `spawn`, `clear-scrollback`, `paste-image`, `append-gitignore`) take no JSON body at all, and the JSON routes parse the body whatever its content type (`c.req.json()`). Only the routes behind `createOperatorRouteGuard` (assistant routes, the task view switch) check the caller.

## Decision

One gate in front of every state-changing API request (`/api/*`, every method other than GET, HEAD, OPTIONS), mounted directly after CORS, deciding with the SAME trusted-origin policy object CORS uses (`resolveTrustedOrigins`):

1. A request that carries neither `Origin` nor `Sec-Fetch-Site` passes. A browser sends `Origin` on every such request of a page, so this is a local program (a script, the Leadwright service, a test), which no header check can stop anyway.
2. A request that carries `Sec-Fetch-Site` but no `Origin` is refused.
3. A request with an `Origin` passes only when the policy trusts that origin (`policy.isAllowed`). This makes simple requests obey the list that preflighted requests already obey.
4. Under the policy mode `any` (every origin is trusted, so the Origin proves nothing) the request must in addition be same-origin: `Sec-Fetch-Site: same-origin`, or, when the browser sent no `Sec-Fetch-Site` (plain http from another device), the `Origin`'s host and port equal the request's `Host` or its `X-Forwarded-Host` (the development proxy rewrites `Host` and records the original there; a foreign page cannot set that header on a simple request).
5. A refusal is `403` with `{ "error": "cross_site_write_refused", "reason": <closed vocabulary> }` before any handler runs.

The stricter `createOperatorRouteGuard` stays in front of its routes unchanged.

Rejected: guarding only the terminal routes with the operator guard (leaves about ninety other writes open and breaks every scripted caller of those five); a JSON content-type requirement on every route (does not cover the body-less and multipart routes); refusing every request without an `Origin` (breaks the Leadwright service and scripted callers and stops no attacker who can run a program).

## Acceptance criteria

- **AC-1** Given a web page of an origin the server does not trust, when it sends a state-changing request to the API (for example ending a task's terminal session), then the request is refused with 403 before anything changes, and the terminal session keeps running.
- **AC-2** Given the WebUI's own pages (on this computer, through the development server, or over the configured remote access), when they send state-changing requests, then everything works as before.
- **AC-3** Given a local program that sends no browser headers, when it calls a state-changing route, then the call works as before.
- **AC-4** Given a server that is set to trust every origin, when a page of another origin sends a state-changing request, then it is refused, and the WebUI's own page still works, also over plain http.

## Edge cases the tests must pin

- **E-1** GET, HEAD and OPTIONS (the CORS preflight) are never refused by the gate; the terminal's WebSocket upgrade is untouched.
- **E-2** `Origin: null` (sandboxed frame, file page) is refused.
- **E-3** `Sec-Fetch-Site: cross-site` with a trusted Origin passes under the modes `loopback`, `allowlist` and `profile-tailscale` (a trusted origin may call across origins, as CORS allows today), and is refused under `any`.
- **E-4** Under `any` without `Sec-Fetch-Site`: Origin host and port equal `Host` passes; a different host or port is refused; a malformed Origin is refused (the reason is not fixed).
- **E-5** A body-less `POST`, a `text/plain` `POST` carrying JSON, and a multipart `POST` from an untrusted origin are all refused (the three simple-request shapes).
- **E-6** Routes outside `/api/` (static delivery) are untouched.
- **E-7** The gate runs after CORS and before the request reaches a route, including routes registered later.

## Constraints

- `server/src/index.ts` (957 lines, ceiling 958) and `server/src/terminal/routes.ts` (554, ceiling 554) must not grow past their recorded size; the bloat baseline stays untouched. The gate lives in its own file under `server/src/lib/`.
- No audit file, no new environment variable, no client change.
- Do not touch `.gitleaks.toml`, `.semgrepignore`, `scripts/ci/`, `.github/`.

## Confidence Calibration
- **Boundaries touched:** every state-changing HTTP route of the server (one middleware); no file or wire format.
- **Empirical probes run:** (filled at the end)
- **Test Completeness Ledger:** (filled at the end)
- **Confidence-pattern check:** (filled at the end)
