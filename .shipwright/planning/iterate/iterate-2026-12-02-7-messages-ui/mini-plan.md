# Mini-plan: WU 7, messages between assistants on the pages and as inbox items (AS-17, AS-19)

Run: iterate-2026-12-02-7-messages-ui. Campaign assistant-sessions, WebUI unit 7 (complexity small, 37 files after the
carried-over hardening). Spec: the campaign sub-iterate file `sub-iterates/7-messages-ui.md` plus the brief (2b, AS-17, AS-19).

## Goal
- Both assistant pages list the messages the assistant sent or received under "Doing now" (`leadwright message list --assistant`).
- A held message (sender in `proposes`, or round 4) is an inbox item: it shows the message text and recipient with the three
  actions; Approve calls the CLI only (WU 6's route). The WebUI never sends or types anything into a session.
- The 14D carried-over hardening the operator named: a server-side in-flight set (409) for double decisions; the literal `null`
  origin refused in every trusted-origin mode; message text on the item view; a read-only browser liveness GET; a `tsx watch`
  argv probe; preview `sanitizeEnv` strips PORT/VITE_PORT/HONO_HOST; the small lows (hostAllowlist copy, fold body limit, comment).

## Contract consumed (Leadwright origin/main 99da696, unit 7 #173)
- `message list [--assistant <id>]` -> `{ messages: { <id>: { rev, from, to, about?, replyTo?, text, at, round, state } } }`, no id field.
- Open `message` item: `{ kind: "message", assistant: <sender>, ref: <message id> }`; `item approve` delivers it, `item decline` is refused.
- The state reader never holds message bodies (design), so text comes through the CLI, one read per sender.

## Changes
1. Server: `routes/org-messages.ts` (GET `/api/org/leads/:id/messages`, `pickMessages`, `readMessagesOf`), `routes/org-assistant-items.ts`
   (the item list moved out of org-approvals.ts, now async: a `message` item gets `messageText`/`messageToName`; the GET carries the
   CLI-read site guard because it may start a process), `routes/org-approval-input.ts` (body reading moved out of org-approvals.ts,
   which stays under the bloat limit), an in-flight set in org-approvals.ts (409 `decision_in_progress`).
2. Server hardening: `resolveTrustedOrigins` wrapper (null refused in every mode, incl. an allowlist naming it), `orgWriteGuard`
   refuses `Origin: null` (403), `livenessOf(..., mayRecord)` so only the daemon's GET writes `interruptedAt`, `sanitizeEnv`,
   fold route `bodyLimit`, `org-assistant-edit.ts` imports the one `hostAllowlist`.
3. Client: `AssistantMessages` under "Doing now", message text/recipient in the Inbox row, sheet and "Waiting for you", Approve held
   while the text is unreadable, `decision_in_progress` wording, messages query invalidated after a decision. Types mirrored
   verbatim (`itemsApi.ts`), sync test extended.
4. Tests: org-messages, org-approvals.inflight, resolveTrustedOrigins.null-origin (per mode: policy, CORS echo, operator guard,
   write guard), liveness (browser vs daemon), sanitizeEnv, `tsx watch` probe, Inbox message item, AssistantMessages.

## Not built here (carried forward in result.json / the spec)
Feedback-write requiring a trusted Origin in `any` mode; Save-preview counts and bidi stripping; FR-01.45 Updates note; webkit e2e;
sandboxed-viewer WebKit/iOS check; `--if-match` + `rev` (needs Leadwright); finished-output `ref`; `pickConfirm` caller; 375 px e2e bounds.
