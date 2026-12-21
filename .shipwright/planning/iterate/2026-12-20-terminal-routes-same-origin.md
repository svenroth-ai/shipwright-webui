# Iterate Spec: writes from a foreign web page are refused

- **Run:** iterate-2026-12-20-terminal-routes-same-origin
- **Type:** bug (security) · **Complexity:** small (code review is mandatory: the change is one middleware in front of every API write) · **Spec impact:** MODIFY FR-01.31 (network access profile)
- **Status:** built, reviewed, verified

## Problem and root cause

A web page of another site, open in the operator's browser, can change state in the WebUI. Found on `POST /api/terminal/:taskId/close` (it ends a task's terminal session); the cause is general.

Root cause: the server's only cross-origin defence is the CORS middleware (`server/src/index.ts`). CORS decides who may READ an answer and blocks requests that need a preflight. A "simple" request needs none: a `POST` without a body, with a `text/plain` body or with a form/multipart body is sent by the browser and reaches the handler. The handlers do not look at the caller: the five terminal writes (`close`, `spawn`, `clear-scrollback`, `paste-image`, `append-gitignore`) take no JSON body at all, and the JSON routes parse the body whatever its content type (`c.req.json()`). Only the routes behind `createOperatorRouteGuard` (assistant routes, the task view switch) check the caller.

## Decision

One gate in front of every state-changing API request (`/api/*`, every method other than GET, HEAD, OPTIONS), mounted directly after CORS, deciding with the SAME trusted-origin policy object CORS uses (`resolveTrustedOrigins`):

1. A request that carries neither `Origin` nor `Sec-Fetch-Site` passes. A browser sends `Origin` on every such request of a page, so this is a local program (a script, the Leadwright service, a test), which no header check can stop anyway.
2. A request that carries `Sec-Fetch-Site` but no `Origin` is refused.
3. A request with an `Origin` the policy does not trust (`policy.isAllowed`) is refused.
4. A trusted `Origin` is not enough, because the policy trusts whole families (every port on this computer, every `*.ts.net` host, under `any` everything). The request must also come from the WebUI's own page:
   - `Sec-Fetch-Site` present: it must be `same-origin`.
   - `Sec-Fetch-Site` absent (plain http from another device, an old browser): the `Origin` must be one of the WebUI's own origins (`policy.isOwnOrigin`), or its scheme, host and port must equal what the browser used for this server: host and port from the request's `Host`, the scheme from `X-Forwarded-Proto` when a front sets it (`https`/`wss` or `http`/`ws`) and `http` otherwise (the server itself serves no TLS). With the development server in front (`--vite-dev`) the proxy rewrites `Host` and records the original in `X-Forwarded-Host`, so that value counts too, and only then. The development proxy sets that header itself on every request and on the WebSocket upgrade, overwriting whatever the client sent (`client/vite.config.ts`; the proxy library sets it on plain requests only and keeps a client's value).
5. A refusal is `403` with `{ "error": "cross_site_write_refused", "reason": <closed vocabulary> }` before any handler runs, and it appears in the request log.
6. A CORS preflight that asks to send an `X-Forwarded-*` header is refused before CORS answers it, so a foreign page can never send that header.
7. **The terminal's WebSocket upgrade obeys rules 2 to 4** (it is a GET, but it gives keyboard input to a shell). It keeps refusing a missing Origin. The chat's WebSocket is already behind the operator guard.

The stricter `createOperatorRouteGuard` stays in front of its routes unchanged.

Changed after review (code review and doubt review, both at 3552a2f56): rule 4 first trusted every origin the policy trusts, which leaves pages on other local ports and other `*.ts.net` hosts (public Funnel pages included) able to write; `X-Forwarded-Host` was honoured always and a preflighted request could set it; the terminal WebSocket was left out.

Rejected: guarding only the terminal routes with the operator guard (leaves about ninety other writes open and breaks every scripted caller of those five); a JSON content-type requirement on every route (does not cover the body-less and multipart routes); refusing every request without an `Origin` (breaks the Leadwright service and scripted callers and stops no attacker who can run a program).

## Acceptance criteria

- **AC-1** Given a web page of an origin the server does not trust, when it sends a state-changing request to the API (for example ending a task's terminal session), then the request is refused with 403 before anything changes, and the terminal session keeps running.
- **AC-2** Given the WebUI's own pages (on this computer, through the development server, or over the configured remote access), when they send state-changing requests, then everything works as before.
- **AC-3** Given a local program that sends no browser headers, when it calls a state-changing route, then the call works as before.
- **AC-4** Given a server that is set to trust every origin, when a page of another origin sends a state-changing request, then it is refused, and the WebUI's own page still works, also over plain http.
- **AC-5** Given a web page that is not the WebUI's own page, also one on another port of this computer or on another `*.ts.net` host, when it opens the terminal connection of a task or sends a state-changing request, then it is refused; the WebUI's own terminal keeps working on this computer, through the development server and over the configured remote access.

## Edge cases the tests must pin

- **E-1** GET, HEAD and OPTIONS are never refused by the write gate. The preflight guard (rule 6) and the terminal upgrade check (rule 7) are separate.
- **E-2** `Origin: null` (sandboxed frame, file page) is refused.
- **E-3** A trusted Origin with `Sec-Fetch-Site: cross-site` or `same-site` is refused in every mode (another local port, another `*.ts.net` host, an allowlisted origin calling across origins).
- **E-4** Without `Sec-Fetch-Site`: an own origin passes; Origin host and port equal to `Host` passes; a different host or port that is not an own origin is refused; a malformed Origin is refused (the reason is not fixed); `X-Forwarded-Host` counts only with `--vite-dev`.
- **E-5** A body-less `POST`, a `text/plain` `POST` carrying JSON, and a multipart `POST` from an untrusted origin are all refused (the three simple-request shapes).
- **E-6** Routes outside `/api/` (static delivery) are untouched.
- **E-7** The gate runs after CORS and before the request reaches a route, including routes registered later.

- **E-8** A preflight asking for `x-forwarded-host` is refused. A POST with a foreign Origin, no `Sec-Fetch-Site` and `X-Forwarded-Host: <that foreign host>` is refused through the real wiring without `--vite-dev`.
- **E-9** The tests exercise the SAME mount function `index.ts` calls, so a changed order or a removed gate fails a test.
- **E-10** The terminal WebSocket: a handshake whose Origin is trusted but not the WebUI's own (another local port) is refused; the WebUI's own page connects. Record in the browser flow which `Sec-Fetch-*` headers the browser really sends on the handshake.
- **E-11** The header shapes the real stacks send are each pinned by a unit case for every mode: production (Origin equals Host), the development proxy for a request and for a WebSocket upgrade (Host rewritten to the server, `X-Forwarded-Host` carrying the browser's host), also under `any`. The browser-test harness sends exactly what the development proxy sends.
- **E-12** A terminal route set built without an origin check refuses every upgrade (fails closed).
- **E-13** The comparison is scheme-aware: behind an https front, a page at `http://<same name>` (another app on the plain port) is refused for a request and for the terminal connection; the https page passes; an unknown forwarded scheme is no match.
- **E-14** A test pins that the development proxy sets the forwarded host on requests and on upgrades.

## Known residuals (not closed by this change)

- Under the mode `any` without `Sec-Fetch-Site` (plain http), a DNS-rebinding page passes the Origin-equals-Host check. The operator chose to trust every origin in that mode.
- Correction: `GET /api/org/assistants/skill-check` was already guarded by `sameSiteReadsOnly`; unguarded side-effecting reads are closed by iterate-2026-12-21-side-effect-get-same-site.
- No audit file for refusals; the request log carries them.
- Remote access: without `Sec-Fetch-Site` (every WebSocket handshake) the https front passes as an own origin only on the default port 443 and only when the MagicDNS name was readable at server start; otherwise it passes only if the front forwards the browser's `Host` and sends `X-Forwarded-Proto: https`. `server/src/core/setup-access.ts` already relies on the `tailscale serve` front sending `X-Forwarded-Proto: https` and an `X-Forwarded-Host` equal to `Host`; a real browser over that front was not run in this change. The boot warning names the terminal.
- Chrome sends no `Sec-Fetch-*` headers on a WebSocket handshake (measured, Chrome 147), so the terminal check always decides by own origin or Host.

## Constraints

- `server/src/index.ts` (ceiling 958) and `server/src/terminal/routes.ts` (ceiling 554) must not grow past their recorded size; the bloat baseline stays untouched. `routes.ts` may change only at the upgrade's origin check, without adding a line. The gate lives in its own file under `server/src/lib/`.
- No audit file, no new environment variable. The only client changes are the development proxy's forwarded-host header (`client/vite.config.ts`) and the browser-test harness.
- Do not touch `.gitleaks.toml`, `.semgrepignore`, `scripts/ci/`, `.github/`.

## Confidence Calibration
- **Boundaries touched:** every state-changing HTTP route of the server (one middleware); no file or wire format.
- **Empirical probes run:** (1) The new browser flow with the gate mount switched off: the foreign page's close returns 204 instead of 403 (the test fails), restored afterwards. (2) A Node `ws` client against the real Vite proxy in mode `any` (round 3, before the scheme rule): own Origin accepted, foreign Origin refused, a client-sent `X-Forwarded-Host` overwritten. (3) Chrome 147 handshake headers recorded over CDP: no `Sec-Fetch-*` on a WebSocket handshake. (4) The visual capture: a real browser through the real Vite dev server (default mode) reaches a connected terminal on desktop and phone, 0 console errors. (5) Removing one forwarded-host line from `vite.config.ts` turns the config test red.
- **Test Completeness Ledger:** five behaviours (AC-1 to AC-5), all `tested`: unit matrix per policy mode through the real mount function and the real upgrade check (`cross-site-write-gate*.test.ts`, `terminal-upgrade-default-origin.test.ts`), the config fence (`vite-proxy-forwarded-host.test.ts`) and the browser flow `cross-site-write-refused.spec.ts`; 0 untested-testable. Full run in WSL: server 8056 passed, client 6988 passed, 0 failed. Browser flows on the isolated stack: 46 passed, 1 skipped, 0 failed.
- **Confidence-pattern check:** depth: four review rounds; the code review rejected twice, the adversarial review found the unguarded terminal upgrade and the scheme-less comparison and ended without a doubt. Breadth: every state-changing route and the terminal upgrade sit behind one decision function. Not proven: a real browser over the Tailscale https front; a real browser through Vite in mode `any`; production (no `--vite-dev`) end to end in a browser; Safari and Firefox.

## Departures and notes

- Scope grew from one route to every API write plus the terminal connection, because the cause is general (CORS does not stop simple requests).
- The rule was tightened twice after review: from "an origin the policy trusts" to "the WebUI's own page", then to a scheme-aware comparison.
- The development proxy and the browser-test harness now send the forwarded host and scheme; without that the own terminal is refused under `npm run dev` in mode `any`.
- The config test is a text fence: importing `vite.config.ts` failed in the client suite's DOM setup.
- `terminal-copy-paste.spec.ts` was left out of the final browser run: it leaves three task folders behind and trips the harness's contamination guard although its tests pass. Not compared against the base branch.
- The first build round wrote its tests after the code; rounds 2 to 4 wrote them first.
- Two first-round review replies were re-keyed to the recorder's field names (content unchanged) so they could be recorded.
