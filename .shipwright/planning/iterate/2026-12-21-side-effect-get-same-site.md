# Iterate Spec: reads from a foreign web page are refused

- **Run:** iterate-2026-12-21-side-effect-get-same-site
- **Type:** bug (security) · **Complexity:** small (code review is mandatory: the change is one rule in front of every API read) · **Spec impact:** MODIFY FR-01.31 (network access profile)
- **Status:** built, reviewed

## Problem and root cause

The gate added by iterate-2026-12-20-terminal-routes-same-origin (`server/src/lib/cross-site-write-gate.ts`) refuses state-changing requests of a foreign page. GET, HEAD and OPTIONS pass it untouched, on the assumption that a read changes nothing. That assumption does not hold: several GET handlers start a program, call another host or write the task store, and a foreign page can fire a GET without any preflight (an `<img>`, a link, a `no-cors` fetch, a navigation). CORS only hides the answer; the handler still runs.

Routes found by a read-only sweep (two read at the source by the planner, the rest reported by the scout and to be confirmed by the builder's tests where cheap):

| Route | What a read triggers | Site check today |
|---|---|---|
| `GET /api/campaigns/:projectId/:slug/readiness` | a CLI that may run `git fetch` | none |
| `GET /api/external/pr-status` | a call to GitHub for the given PR URL | none |
| `GET /api/external/tasks/:id/transcript`, `/api/external/inbox`, `/api/external/tasks/:taskId/mission-context` | writes derived state to the task store | none |
| `GET /api/triage/:projectId`, `/api/readiness`, `/api/stack-profiles`, `/api/codex-models`, `/api/diagnostics` | local programs (git, probes, CLIs) | none |
| `GET /api/codextender-models` | a loopback HTTP call | none |
| `GET /api/reminders/*` | a CLI per project | refuses `cross-site` only |
| `/api/org/assistants/*`, `/api/org/leads/*` reads | Leadwright CLI | already guarded (`sameSiteReadsOnly`, `cliReadSiteGuard`) |

Correction of the previous unit: its spec listed `GET /api/org/assistants/skill-check` as unguarded. That was wrong; the router-level `sameSiteReadsOnly` in `server/src/routes/org-assistant-wizard.ts` already refuses foreign reads there. This unit corrects that line.

Impact: a foreign page can make the operator's machine run these programs and writes repeatedly. It cannot read the answers and cannot choose what is written. Low severity, real defect.

## Decision

One rule in the existing gate, for every reading API request (`/api/*`, methods GET and HEAD), decided before any handler runs:

1. `Sec-Fetch-Site` is `cross-site` or `same-site`: refused with `403 { "error": "cross_site_read_refused" }`. `same-site` is refused too because another port of this computer is "same site" to a browser, and the write gate already treats such a page as foreign.
2. `Sec-Fetch-Site` is `same-origin` (the WebUI's own page), `none` (an address typed or a bookmark) or absent (a local program, a plain-http origin where browsers send no such header): passes.
2a. **One exemption, a closed list in the gate module:** `GET`/`HEAD` on `/api/external/projects/:projectId/designs/*` passes whatever `Sec-Fetch-Site` says. The design viewer runs in a sandboxed frame with an opaque origin (`server/src/external/design-review/serve.ts`), so every stylesheet, script and screen it loads by a relative URL reaches the server as `cross-site`. The route only serves files of the project's designs folder through the path guard; it starts nothing and writes nothing. Found after the first build round by the planner; the first build would have broken the viewer.
3. OPTIONS is untouched (CORS preflight). The write rules are untouched. The stricter per-router guards stay in front of their routes unchanged; the reminders middleware stays (redundant now, removal is out of scope).
4. A refusal appears in the request log like the write refusals.

No route-by-route guard: a list of "reads with side effects" rots with the next handler, which is how these routes were missed.

## Functionality that must be kept (the builder verifies, not assumes)

- The WebUI's own pages on this computer, through the Vite development proxy and over the https remote-access front: every read works. Through the proxy the browser still sees one origin, so its reads are `same-origin`.
- The terminal and chat WebSocket upgrades (GET): work as before in the browser flows.
- Local programs and tests that send no browser headers.
- Before building, search the client and server for any place where the WebUI hands out an absolute `/api/...` URL meant to be opened from outside the WebUI (mail text, PR text, copied links), and for any client code that reads the API from another origin directly (absolute URLs, a second port). If one exists, STOP and report it instead of breaking it.

## Acceptance criteria

- **AC-1** Given a web page that is not the WebUI's own page, when it makes the browser send a reading request to the API (an image, a link, a script request, a navigation), then the request is refused with 403 before any handler runs.
- **AC-2** Given the WebUI's own pages, an address typed into the browser, or a local program without browser headers, when they read from the API, then everything works as before.

## Edge cases to test

- **E-1** `cross-site` GET and HEAD: 403, the route's handler is not called (spy).
- **E-2** `same-site` GET: 403.
- **E-3** `same-origin`, `none`, absent header: handler runs.
- **E-4** The header value is compared exactly, as the write gate compares it (`decideOwnPage`): another letter case or padding is an unknown value and is refused (fail closed); an empty value counts as absent.
- **E-5** OPTIONS preflight behaves as before; a write with `same-origin` behaves as before (no regression in the write rules).
- **E-6** A non-API path (the client bundle, `/`) with `cross-site` passes: a link from another site to the WebUI itself must still open.
- **E-7** Mounted through the real gate mount (`mountCrossSiteGates`), at least two of the side-effect routes above answer 403 to a `cross-site` GET without their dependency being called.
- **E-9** A `cross-site` GET of a designs file passes the gate; a path that only resembles it (`/api/external/projects/x/designs` without a file, `/api/external/projects/x/designsX/y`, `/api/external/projects/x/y/designs/z`, an encoded slash or `..` segment that would leave the prefix) gets no exemption.
- **E-10** Browser flow: the design viewer and a design-gate thumbnail, in their sandboxed frames, still load a mockup together with a relative stylesheet or script.
- **E-11** A test names every exempt route and fails when the list grows without the test changing; the gate derives its matchers from that same list, so the test pins what the gate decides from.
- **E-8** Browser flow: a page of a foreign origin triggers a read of a side-effect route (image or `no-cors` fetch); the server refuses it; the WebUI's own page still loads its data. Extend `client/e2e/flows/cross-site-write-refused.spec.ts` or add a sibling spec with the same harness.

## Known residuals

- A browser sends no `Sec-Fetch-Site` to a plain-http address that is not this computer (for example a raw Tailscale IP). There this rule does not protect reads. The assistant routes carry a required client header for that case; extending that to every read is a larger client change and not part of this unit.

- A link to a side-effect read that is opened from outside the browser (a desktop mail client, a chat app, a PDF reader) arrives as `none`, and a browser without Fetch Metadata sends no header: both pass. The lasting fix is the one this unit leaves out (side effects move to POST, or a required client header).
- Content the WebUI renders on its own origin can still fire a read: an image in assistant or project markdown with an `/api/...` source (`MarkdownText.tsx`, `DocumentMarkdown.tsx`; the chat already turns images into links), or a link an agent prints and the operator opens from the terminal. No `Sec-Fetch-Site` rule can see this.
- Behaviour change, accepted: an absolute `/api/...` link opened from a sandboxed HTML preview (`SmartViewer/HtmlRenderer.tsx`) or from another web site is now refused with 403. No WebUI workflow uses such a link.

## Out of scope

Converting side-effecting GET routes to POST; removing the redundant reminders middleware; any change to the write rules or the terminal check.
