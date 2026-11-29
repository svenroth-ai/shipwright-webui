# Mini-plan: board card shows whose session it is (AS-3)

Run-ID: iterate-2026-11-29-1-board-whose-session · Campaign `assistant-sessions`, unit 1 · Complexity: small

## Problem
A Task Board card that belongs to an assistant (a Leadwright lead; "assistant" is the UI word) shows only a
nameless grey robot glyph (created by a lead) and, separately, a grey claim chip with the raw lead id. The
operator cannot see at a glance which assistant a card belongs to, and the two signals disagree once a claim is
released (the claim chip disappears, so a finished assistant task reads as the operator's own).

## Goal (AC frozen in ac-record.jsonl)
1. A task an assistant created or claims shows that assistant's name in one purple pill with a
   robot icon; while it is claimed, the pill also says since when.
2. An operator task shows no pill.
3. The pill meets WCAG AA in the light tone (white card) and the dark tone (dark glass), and has an accessible
   name "Assistant: <name>".

## Approach
- `client/src/lib/assistantOwner.ts` (pure): owner = `claimedBy` (live holder) > `lead:<id>` origin tag
  (the creator record; no separate creator field exists). `leadHandoff.leadId` was in the first draft and was
  dropped after the external plan review: nothing writes it today, so its lifecycle across release and reopen
  is undefined. Name = org chart `leads[id].name` by own-property
  lookup (untrusted id), else the id.
- `client/src/components/external/TaskCardAssistantPill.tsx`: `AssistantPill` (shared look, `light`/`dark`
  tone, `role="img"` + `aria-label`) and `TaskCardAssistantPill` (task -> owner -> name via the cached
  `useOrgChart()` query the board already runs; never gated on org-chart presence).
- `TaskCard.tsx`: the pill replaces `LeadOriginGlyph` (FR-04.11) and `ClaimChip` (FR-04.22) — one chip per
  card as mockup 03-board shows, placed after the state pill. FR-04.22's who-and-since stays visible.
- Tokens `--assistant*` in `weather-deck.css`; two new contrast rungs in `tokens.contrast.test.ts`.
- Expander strings: "Lead details" -> "Assistant details", "Lead: x" -> "Assistant: x" (UI word).
- E2E: `claim-chip-filter.spec.ts` and `lead-board-surface.spec.ts` follow the new test ids; the latter seeds a
  named assistant and asserts the name.

## Alternative approach considered
- Keep the glyph and the claim chip, only recolour them purple — rejected: two chips per card disagree on whose
  task it is; the approved mockup replaces both with one chip.
- Origin tag before claim holder — rejected: the session is run by the holder; the creator is kept in the
  accessible name ("created by ...") when it differs.

## Out of scope (follow-ups)
- "Run now" instead of "Launch" on an assistant card (mockup 03-board item 1) — changes the launch path label;
  belongs with the start route (WU 4A1).
- Filter by assistant name in the Bot menu (mockup item 2), "Mine" option, removal of the claim toggle.
- The purple pill in the Inbox and on the assistant pages (later units use `AssistantPill tone="dark"`).

## Risks
- Name lookup reads the org chart endpoint, which WU B1 will move to `leadwright.json`; the pill only consumes
  `leads[id].name` and falls back to the id, so B1 must keep that projection.

## Design decision: purple wins over the grey board frame
The approved frame `lead-sessions-mockups/frames/03-board.board.desktop.html` draws the whose chip grey
(`--color-muted-bg` / `--g700`), while the unit spec (scope line and AC1, "shows the assistant's name with the
purple pill") and the brief, section 0 ("Everything an assistant produced carries a purple pill"), ask for
purple. The frozen, operator-approved unit AC and brief section 0 both say purple (the brief header ranks the brief above unit files; it says nothing about mockups), so the
chip is purple; its dark tone reuses the mockup's own purple (`markers.css` `.inbox-chip.is-assistant`). The
frame's layout (one chip, bot glyph + name, after the state pill, replacing glyph and claim chip) is followed.
Raised by the Stage-1 spec review (round 1 REJECT); listed for the operator in result.json.

## Review follow-through
- External code review (low): a claim with a missing or unparseable time was not announced; the accessible name
  now says "claimed" whenever the owner comes from a claim. Fixed with tests.
- Stage-1 review: stale glyph test id in `leadwright-gate-org-presence.spec.ts` fixed; the FR-01.01 row text
  (glyph and claim chip) refreshed in plain words.
