# Iterate ADR: Messages between assistants on the pages and as inbox items (WU 7, AS-17, AS-19)

Run: `iterate-2026-12-02-7-messages-ui` · campaign `assistant-sessions`, unit 7 · branch
`iterate/campaign-7-messages-ui` · effective complexity small (Step 3.4: no upgrade; the diff is large, so the
review cascade ran).

## Context

Assistants now write to each other (Leadwright stores the message and wakes the recipient). The operator could
not see those conversations in the Command Center, and a message Leadwright holds for approval (a sender that only
proposes, or a fourth message in a pair and topic) showed in the Inbox without its text, so Approve would have
been a blind click. The 14D review also left four hardening items the operator named: a second tab could start a
second decision for the same item, the literal `Origin: null` was accepted in `any` mode, a browser GET of a
session's liveness could write `interruptedAt`, and the preview child inherited the server's listen settings.

## Decision

- Contract consumed: Leadwright CLI v1 from `origin/main` 99da696. `message list [--assistant <id>]` returns
  `{ messages: { <id>: { rev, from, to, about?, replyTo?, text, at, round, state } } }` (no `id` field); an open
  `message` item is `{ kind: "message", assistant: <sender>, ref: <message id> }`; `item approve` delivers it,
  `item decline` is refused for it.
- `GET /api/org/leads/:leadId/messages` (`org-messages.ts`): one `message list --assistant <id>` through the
  shared read limiter and the cross-site read guard; newest first, at most 20 plus the total. Both assistant pages
  list it under "Doing now" (`AssistantMessages`).
- The state reader never holds message bodies (by design), so a held message's text comes from the same CLI read,
  one read per sender, one after another, at most four senders, 2.5 s each, only while a message item is open.
  `AssistantItemView` gains `messageText` and `messageToName` (null when unread). The item must name the message's
  sender, else the text is not shown for it. While the text is null, Approve is off with a sentence: a message is
  never approved unseen. The Inbox row, the sheet and "Waiting for you" show the full text, unclamped.
- In-flight set in `org-approvals.ts`: a second approve or decline for an item (or confirm for an output) while
  the first is running answers 409 `decision_in_progress`, released in `finally`. Leadwright's own lock and its
  "no longer open" refusal stay the authority for cross-process and cross-server races; this only stops the same
  server asking twice.
- `resolveTrustedOrigins` wraps the policy so the literal `null` (trimmed, any case) is trusted in no mode
  (loopback, allowlist, any, profile-tailscale); `orgWriteGuard` also refuses `Origin: null` with 403
  `origin_null_refused`.
- The liveness GET records `interruptedAt` only for a call carrying the verified daemon token (the boot sweep still
  records); a browser read changes nothing.
- Preview `sanitizeEnv` also drops `PORT`, `VITE_PORT` and `HONO_HOST`; the fold route has an 8 KB body limit; one
  `hostAllowlist`; a `tsx watch` argv test derived from the real dev script.

## Rejected alternatives

- Keep message bodies in the state reader (B): widens a deliberately narrow reader and puts every body in memory.
- Link only to the assistant page (C): the operator would still approve without reading.
- Drop the in-flight set and rely on Leadwright alone: the operator asked for the server-side guard, and it costs one Set.

## Consequences

- `GET /api/org/assistant-items` can now start up to four short Leadwright processes while a message item is open;
  it carries the cross-site read guard and shares the limiter. A fifth sender's held message stays unreadable
  (Approve off) until older items are decided; carried over.
- Without a configured Leadwright checkout a message item shows no text and Approve stays off.

## Architecture Review (external, `--mode architecture`)

glm approve, openai revise. openai wanted the in-flight set dropped in favour of Leadwright's once-only guarantee.
Kept: the operator asked for it; the ADR names Leadwright's lock and refusal as the authority beyond one server.

## Internal reviews

`plan_internal` and `architecture_internal`: not applicable (effective complexity small).

## External-Plan-Review-Findings

glm revise, openai revise. Dispositions: decline on a message is disabled with a note (already); CLI reads are
bounded, fail open (Approve off) and only run while a message item is open (accepted-and-fixed: sequential, short
deadline); in-flight set released in `finally` (accepted); message state words mapped in the UI (accepted);
the join by `ref` is verified against the sender (accepted).

## External-Code-Review-Findings

openai: (1) the same four senders are always read, a fifth is starved: accepted, carried over (rotation or an
on-demand read); (2) a clamped preview next to Approve: accepted-and-fixed, the text is shown in full; (3) the browser
test mocks the approve route: rejected-with-reason, the server's CLI round trip is covered by the route tests
(`org-approvals`, `org-messages`). glm: `at` not validated as a time: accepted-and-fixed; `livenessOf` callers:
checked, only the GET route and the boot sweep call it; the case-insensitive port strip: kept on purpose (Windows
environments are case-insensitive).

## Review cascade

Spec-reviewer PASS. Code-reviewer: sequential sender reads, sender id filter, truer notes and test timing
(accepted-and-fixed); a null-origin filter in the CLI-read guard (optional, carried over). Doubt-reviewer: a time
budget for the item list (accepted-and-fixed, 2.5 s per read); the clamp (fixed); decision keys per item, in-process
only (rebutted: Leadwright's lock and open-state refusal); out-of-date liveness contract text (fixed).

## Self-Review

See `self-review-payload.json` in the run folder: 8 of 8 pass. The hygiene probe found nothing.

## Confidence Calibration

Boundaries: the Leadwright `message list` reply, the item view mirrored on the client, and the origin policy.
Probes run: (1) a conformance probe of the `message list` parser against the vendored Leadwright state schema:
no finding; (2) the server/client type sync test: no finding; (3) per-mode `Origin: null` probes (policy, CORS echo,
operator guard, write guard) in all four modes: no finding. Two consecutive probes without a finding: asymptote
reached. Not probed: a real Leadwright process answering `message list` (live suites stay behind their env gate).

## Follow-ups (not in this unit)

Design-feedback write requiring a trusted Origin in `any` mode (`isOwnOrigin` is false there, so it needs
Sec-Fetch-Site logic); save-preview counts and bidi stripping; the FR-01.45 Updates note; a webkit e2e run and the
WebKit/iOS check of the sandboxed viewer; `--if-match` and `rev` on approve (a Leadwright contract change);
finished outputs still sending `ref`; the unused `pickConfirm`/confirm route; a 375 px bounds assertion; a short TTL
cache for message reads; rotating the senders read per request.
