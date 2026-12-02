# Mini-plan: WU 14D, Approve / Decline / Discuss on assistant items (AS-19)

Run: iterate-2026-12-02-14d-assistant-item-actions. Campaign assistant-sessions, WebUI unit 14D.
Spec: the campaign sub-iterate file `sub-iterates/14D-assistant-item-actions.md` plus the brief (AS-19, decision 1).

## Goal
Every open item an assistant waits on shows the same three actions (Approve, Decline with a reason,
Discuss) in the Inbox row, the Inbox detail sheet and the assistant page's "Waiting for you"; always
visible, also at 375 px. Approve/Decline go through WU 6's routes (`leadwright item approve|decline`
with the operator secret on the server). Discuss only navigates to the session's terminal. Nothing is
ever typed into a session; an ordinary session question keeps "Answer in the terminal".

## Contract consumed (read from Leadwright origin/main 99da696, `schemas/leadwright-cli-contract.json` v1)
- `item approve <item id> [--reason]`: output_approval (approve output), assistant_approval (confirm),
  message (deliver), card_proposal (create card); other kinds refused (validation).
- `item decline <item id> --reason`: output_approval, assistant_approval, card_proposal; message refused.
- Neither takes `--if-match`: an LW contract follow-up, not invented here.

## Changes
1. Client: one shared `components/assistant-items/AssistantItemActions` (dark/light tone) with
   per-kind enablement from the contract above, a pending state on every button, re-read of the item
   list (and the assistant page) after every attempt, plain-words errors, `outcomeUnknown` said as
   "may have been decided". Decline asks for a reason in a popover. Discuss navigates via
   `buildTaskTerminalDeepLink`; disabled without `sessionTaskId`.
2. Inbox: items become Triage-look rows (`.inbox-row.is-ax`, purple pill, always-visible actions) in a
   "Your assistants" group; the title opens a light detail sheet with the same actions.
3. Assistant page: "Waiting for you" lists this assistant's items with the same component (same query).
4. API: `approveItem`, `declineItem`, `ItemDecisionView` mirror; schema-sync test extended. The confirm
   route is not called from the client: `item approve` on an assistant_approval item confirms it.
5. Server hardening carried from WU 6 / 4A3 reviews: approve/decline/trust replies must read as asked
   (else 502 `leadwright_reply_invalid` + `outcomeUnknown`); refusals drop `current`/`problems`; 8 KB
   `bodyLimit` (413); trust route 404 `leadwright_absent` without leadwright.json; shared
   `hostAllowlist`; fold route guard order = approvals (operator guard before orgWriteGuard);
   `outputRef` (may be a host path) dropped from `AssistantItemView`; duplicate maxItems test dropped.
6. Design-review artifacts served with `Content-Security-Policy: sandbox allow-scripts allow-modals`
   (opaque origin) and the overlay iframe without `allow-same-origin`, so agent-authored design script
   cannot POST operator routes (the WU 4A3 self-approval path). Bridge posts with target `*`, installs
   an in-memory localStorage; host accepts origin "null" from its own iframe only.
7. Small carried items: "What it finished" capped at the newest 100 + total; Doing now says when the
   roster could not be read; org-page decisions focus-order e2e expects the "Add note" toggle.

## Tests
Unit (vitest): component, Inbox integration, page section, no-writepath fence for the new folder,
server hardening, serve CSP, page-view cap, schema sync. E2E (Playwright, Windows): 375 px and desktop
visibility, Approve touches no session, Discuss opens exactly its session, design gate flow 100 with
the sandboxed viewer, decisions focus order.

## Alternative approach considered
Confirm an assistant_approval through `POST /api/org/outputs/:id/confirm` (needs `outputId` in the
view) — rejected because `item approve` already confirms it, which keeps one route per button.
Serve design artifacts from a separate origin (port) — rejected because a second listener is a new
standing mechanism; the CSP sandbox gives the same opaque origin with no new server.

## Deferred (recorded as follow-ups)
`--if-match` for item approve/decline (LW contract); liveness GET writing `interruptedAt`; a
`tsx watch` argv probe; message/card text in the item view (WU 7 / WU 12 scope).
