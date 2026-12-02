# Iterate ADR: Approve, Decline, Discuss on assistant items (WU 14D, AS-19)

Run: `iterate-2026-12-02-14d-assistant-item-actions` · campaign `assistant-sessions`, unit 14D · branch
`iterate/campaign-14D-assistant-item-actions` · effective complexity medium (Step 3.4: no upgrade, diff 1.8k LOC).

## Context

The operator saw what Leadwright's assistants wait on (in the Inbox and on the assistant page) but could not
act on it there. AS-19 and binding decision 1 require the same three actions, always visible and on a phone,
in both places. The Inbox must never type into a session. One-click operator decisions would also have been
reachable from agent-authored design-review pages served on the WebUI's own origin (the WU 4A3 residual).

## Decision

- One shared client component `components/assistant-items/AssistantItemActions` (dark tone in the Inbox row,
  light tone in the Inbox detail sheet and on the assistant page's "Waiting for you"). Approve and Decline go
  through WU 6's routes (`leadwright item approve|decline`, operator secret server-side); Discuss only
  navigates to the item's task terminal (`buildTaskTerminalDeepLink`).
- Per-kind matrix from the Leadwright CLI contract v1 (read from Leadwright `origin/main` 99da696):
  | kind | Approve | Decline | Discuss |
  |---|---|---|---|
  | output_approval | yes (approves the output) | yes | when it came from a session |
  | assistant_approval | yes (confirms it) | yes | same |
  | message | yes (delivers it) | disabled: "A held message cannot be declined" | same |
  | card_proposal | yes (creates the card) | yes | same |
  | any other / newer kind | disabled with a sentence | disabled | same |
  The three buttons always render; a verb Leadwright refuses is disabled with a sentence, never hidden, so the
  row keeps the mockup's shape. A newer kind is never offered a generic Approve.
- `assistant_approval` is confirmed through `item approve`, so the client has no `confirmOutput` and the
  view carries no `outputId`. The `POST /api/org/outputs/:id/confirm` route stays mounted for other callers.
  `outputRef` (it may be a host path) is dropped from `AssistantItemView`.
- **learning_fold stays a link** (the fold reminder above the list). Folding takes `--if-match` with the list
  the operator saw, and only the assistant page shows that list, so a one-click Approve in the Inbox would fold
  a list nobody read.
- A lost reply (`outcomeUnknown`) holds Approve and Decline for that item **in every place it is shown in
  this tab** (one query client; a second tab or device is guarded only by Leadwright's own state check) until a read of the list has succeeded after that reply. A failed re-read keeps the hold, and "Check again"
  re-reads but never re-sends. A decision Leadwright confirmed drops the item from the cached list at once.
  While any instance is deciding, all of them are disabled (shared `mutationKey`).
- Server hardening carried from the WU 6 and 4A3 reviews:
  - approve, decline and trust replies must say what was asked (else 502 `leadwright_reply_invalid` +
    `outcomeUnknown`)
  - refusals drop `current` and `problems`
  - an 8 KB `bodyLimit` returns 413
  - trust without `leadwright.json` returns 404 `leadwright_absent`
  - one shared `hostAllowlist`
  - the fold route's guard order now matches the approval routes
  - "What it finished" is capped at the newest 100 with the total
- Design-review isolation: every design response, error answers included, carries `Content-Security-Policy:
  sandbox allow-scripts allow-modals` and `nosniff` (an opaque origin, so its requests carry `Origin: null` and
  the operator guard refuses them). The overlay iframe drops `allow-same-origin`. The bridge posts with target
  `*` and stands in an in-memory `localStorage` and `sessionStorage`. The host accepts only
  `event.origin === "null"` from its own iframe's window, and only the validated feedback payload. It does NOT
  save it on arrival: the viewer is agent script and can post it without any click, and a feedback round is
  the operator's verdict on the mockups. The host shows the exact text in its own preview, asks "Save it as
  the next round?", and only the operator's Save click there writes that text (3f-bis doubt and code
  review). While feedback is pending, further posts are ignored, so the script cannot swap the text after
  the operator read it; Discard clears it for a fresh Export. The feedback POST itself refuses
  `Origin: null` and cross-/same-site fetch metadata (403) and any body that is not `text/markdown` (415), so
  the viewer cannot write a round by a direct or no-cors request either. Only the designs folder's root
  `index.html` is the viewer (bridge, `frame-ancestors 'self'`); a nested `index.html` is a screen.

## Rejected alternatives

- Confirming `assistant_approval` through the confirm route (needs `outputId` in the view); `item approve`
  already confirms it.
- A link from each Inbox item to a single action panel on the assistant page: breaks the mockup's "same three
  actions in the Inbox row".
- Serving design assets from a second origin (port): a new standing listener for the isolation a CSP sandbox
  header gives.
- `Access-Control-Allow-Origin` on design assets so the sandboxed viewer can load same-server fonts, module
  scripts and fetch. A sandboxed document sends no Referer (probed), so CORS could not be limited to our own
  pages: any website could then read a project's design files.

## Consequences

- Probed in Chromium: a CSP-sandboxed design page still loads images and Google-hosted fonts, but same-server
  `@font-face`, `<script type=module>` and `fetch` fail. The Shipwright design kit uses none of these. A
  hand-written design that does will render degraded (follow-up).
- The design viewer's feedback draft and round counter last only while the overlay is open (in-memory
  storage). The server still numbers the saved rounds.
- Screens other than `index.html` carry no `frame-ancestors`: the opaque viewer that frames them has an origin
  no source expression can match.
- Approve/Decline are not optimistic-concurrency safe until Leadwright adds `--if-match` (follow-up). The hold
  and Leadwright's own "no longer open" refusal limit a double decision.

## Architecture Review (external, `--mode architecture`)

Verdicts: glm **approve**, openai **approve**. Both pick option A (one shared component plus the CSP header).
glm (low) suggested shipping the CSP change separately. Declined: 14D's one-click actions are what make the
4A3 residual exploitable, so the two ship together.

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** low
- **Summary:** Option A is right and smallest. Settle the per-kind behaviour and the bridge message check.
- **Findings:**
  - necessity (low, accepted)
  - smallest option (low, accepted)
  - bridge must never turn a message into an action (medium, fixed): the handler checks origin, source and payload; the bridge test runs the bridge.
  - pickDecision must match the verb (low, fixed)
  - per-kind decisions (medium, fixed: matrix above)
  - failure paths (low, fixed: pending state, outcomeUnknown hold, Discuss disabled without a session)
  - bundled carry-overs (low, declined: the spec binds them to 14D)
- **Known limitations:** none beyond Consequences.
- **Status:** 5 fixed, 1 declined.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes · **Verdict:** approve with changes, no high.
- Blind approval of message/card content (medium): **disclosed**. The item view carries no message or card
  text yet; that is WU 7 / WU 12 scope (follow-up). The operator can Discuss first.
- Opaque-origin CORS loads (medium): **probed, disclosed** (Consequences).
- Storage regression (medium): **fixed in part** (sessionStorage stand-in too). Persistence loss disclosed.
- Refusal text comment (low): **fixed** (the comment now says the sentence may name a host path, shown to the
  operator only).
- Finished outputs still send `ref` (low): **disclosed, follow-up** (it predates 14D; 14B's page needs a
  decision).
- Liveness GET reachable by no-cors from design pages (low): **disclosed, follow-up**, with the liveness item.
- frame-ancestors on an opaque response, WebKit (low): **disclosed**.
- Finished sort by proposal time (low): **disclosed, follow-up**.
- Shared pending state (low): **fixed** (`mutationKey` + `useIsMutating`).
- Unused confirm route (low): **recorded** above.
- Carry-over ledger (low): learning_fold decided above. trustedOriginPolicy was already done on main.
  Preview sanitizeEnv is left as a follow-up.

## External-Plan-Review-Findings

| Finding | Severity | Disposition |
|---|---|---|
| Per-kind button states for message / unsupported verbs | high (glm) | accepted-and-fixed: matrix above, each disabled verb carries a sentence; tests per kind |
| learning_fold decision unstated | medium | accepted-and-fixed: stays a link, reason above |
| Bridge trust boundary: source check and payload | medium | accepted-and-fixed: origin + source + payload validation; bridge run in a vm test; Origin null refused on operator routes (hardening tests) |
| confirmOutput dropped | medium | accepted-and-fixed: recorded above; ItemDecisionView in schema sync |
| Second decision while outcome unknown / failed re-read | high (openai) | accepted-and-fixed: per-item hold until a successful read, Check again never re-sends, tests with two instances |
| Session identity of Discuss | medium | rejected-with-reason: `sessionTaskId` is the task whose session raised the item; the terminal is per task, so it cannot land in another task's session |
| Finished cap without paging | low | rejected-with-reason: the carried 14B item asks for the cap; the dialog says "newest N of M" |
| Popover at 375 px | low | rejected-with-reason: Radix collision handling with `w-[min(26rem,92vw)]` |
| bodyLimit scope | low | accepted: per route, 413 tested on all four |
| a11y of the new rows | low | accepted: rows use the Triage row markup, the actions are buttons, and the decisions focus-order e2e is updated |

## External-Code-Review-Findings

| Finding | Severity | Disposition |
|---|---|---|
| Hold per instance, not per item | medium (both) | accepted-and-fixed |
| Success followed by a failed refresh re-enables buttons | medium (openai) | accepted-and-fixed: decided item dropped from the cache |
| `trust clear` idempotent reply returns 502 | medium (glm) | rejected-with-reason: Leadwright replies `trusted: on` (the requested state) on every path, read in `daemon/leadwright-cli-approval.ts` at origin/main |
| Screens without frame-ancestors | low | rejected-with-reason: disclosed in Consequences |
| Moved exports | low | rejected-with-reason: tsc is clean; no other importer |
| Held note when polling stopped | low | rejected-with-reason: the note always offers Check again |
| vm bridge test is a smoke | low | accepted: e2e flow 100 drives the real viewer |
| First-load transport failure says "Nothing waits" on the page | low | accepted-and-fixed: `unread` flag, tested |
| 375 px bounds | low | rejected-with-reason: `toBeVisible` plus the layout rule; a bounds assertion is a follow-up |

## Doubt-Review answers (Stage 3)

| Doubt | Severity | Answer |
|---|---|---|
| A dropped connection, a gateway 5xx or an unreadable body never set the hold | medium | fixed: `mayHaveRun` holds on every failure that is not a definite refusal (tested) |
| A local cache edit after another item's decision ended a hold with no read | medium | fixed: the edit keeps `updatedAt` = last read; holds are scoped per query client (tested: A held, B approved, A still held) |
| `pickConfirm` accepts any `result` string | low | rebutted: the confirm route has no client caller after 14D (the Inbox confirms through `item approve`); pinning its result goes with the confirm-route follow-up |
| `pickDecision` does not tie the nested `item` to the asked id | low | rebutted: the contract's top-level `id` is the item asked for, and the command name is checked upstream; the nested object is Leadwright's own record of that id |

## Campaign 3f-bis review cascade (after merging main: 4A3, 9B, 11)

| Finding | Severity | Answer |
|---|---|---|
| The design viewer can post the feedback message itself, with no click, and the host saved it as the operator's round (an all-APPROVED round in the operator's name) | high (doubt) | fixed: the host holds the message and saves only on its own Save click; the feedback POST refuses `Origin: null`, cross-/same-site fetch metadata and non-`text/markdown` bodies (tested, e2e flow 100 clicks Save) |
| The Save prompt showed no content, and a later post silently replaced the pending text | medium (code) | fixed: a host-rendered preview of exactly what Save writes; the first post wins while one is pending (tested, e2e checks the preview) |
| The feedback POST does not require a trusted Origin; in `any` mode another site can pass the preflight over plain http | low (code) | carried over to WU 7 with the `any`-mode item |
| FR-01.45 has no Updates note for the extra Save click | low (spec) | carried over to WU 7 |
| Design-serve error answers went out without the sandbox CSP | medium (code) | fixed: CSP and `nosniff` set first in the handler (tested for 400/404/415) |
| `nosniff` left off design assets | low (code) | fixed: every served type has an explicit MIME type |
| Opaque-origin test missed decline and plain-http `Origin: null` | low (code) | fixed |
| A nested `index.html` got the bridge and `frame-ancestors 'self'` | low (doubt) | fixed: only the root `index.html` is the viewer (tested) |
| A client-side drop while the CLI still runs, or a second tab/device, can send a second decision | medium + low (doubt) | carried over to WU 7: a server-side per-item in-flight refusal (409); the hold is per tab, worded so above |
| `any` mode (HONO_HOST/open profile): `isAllowed("null")` is true for CORS, the terminal WebSocket and the plain-http org write guard | medium (doubt) + low (code) | carried over to WU 7: reject the literal `null` origin in every mode; the mode already trusts every website |
| WebKit / iOS Safari run of the sandboxed viewer; fold route has no `bodyLimit`; third `hostAllowlist` copy in `org-assistant-edit.ts`; `AssistantFinished` header comment; `rev` with `--if-match` | low | carried over to WU 7 |

## Self-Review

See `self-review-payload.json` in the run folder: 8 of 8 pass. The hygiene probe found nothing.

## Confidence Calibration

- **Boundaries touched:**
  - the Leadwright CLI JSON reply into the route projection (`pickDecision`, `pickTrust`)
  - server types into the client mirror
  - the design-serve response into the sandboxed iframe, and the bridge postMessage into the host handler
- **Probes run:**
  1. Scripted CLI replies with a verb/state mismatch, a trust mismatch, and refusals carrying `current`/`problems` (hardening tests): finding, the reply checks were missing; fixed.
  2. The same suite re-run green: no finding.
  3. Schema-sync over `ItemDecisionView` and the `outputRef` drop: no finding.
  4. A Chromium probe of a CSP-sandboxed page: finding, same-server font/module/fetch fail; images pass.
  5. Chromium probe with `Access-Control-Allow-Origin` gated on Referer: finding, an opaque page sends no Referer, so the gate is impossible. Decision: no CORS, disclosed.
  6. The bridge run in a vm with throwing storages: finding, sessionStorage had no stand-in; fixed.
  7. The bridge vm re-run: no finding.
  8. e2e flow 100 driving the real sandboxed viewer: no finding.
- **Asymptote:**
  - The reply projection ends with two consecutive no-finding probes (2, 3).
  - The bridge ends with two (7, 8).
  - The CORS question is closed by decision, not by further probing.
- **Not probed:**
  - WebKit / iOS Safari: Playwright ran Chromium only on Windows.
  - A real Leadwright CLI: never run, by campaign rule.

## Follow-ups (not in this unit)

1. Leadwright contract: `--if-match` on `item approve`, `item decline` and `output confirm`, plus `rev` in the
   item view.
2. The liveness GET writes `interruptedAt` without an audit, and a design page can reach it with a no-cors GET.
3. A `tsx watch` argv probe test.
4. Message text and card title in the item view (WU 7 / WU 12), until then Approve on those is blind.
5. Finished outputs still send `ref`, and sort by proposal time.
6. Same-server fonts, module scripts and fetch in hand-written design pages.
7. The preview `sanitizeEnv` carried note.
8. A 375 px bounds assertion in the e2e, and a test that pins AC 3 at InboxPage level.
9. `org-approvals.ts` is at 299 lines.
10. `org-approvals.test.ts` was already 493 lines on main.
