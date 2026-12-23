# Iterate: tablet density (FR-01.38, FR-01.86)

Run: `iterate-2026-12-22-tablet-density` · Type: change · Complexity: medium (app-wide styles, changed criteria of the touch layout)

## Why

On the iPad "everything is somewhat too large" (operator, 22 December 2026): pills, filter pills on Board, Triage and Inbox, the sliding switches, the rows of the file tree, tabs and header tools. Unit 3a fixed the chat's message box and the Environment card with one rule; this unit applies the rule to the rest of the app at tablet width.

## The rule

On a touch device at tablet width (`html[data-input="touch"]:not([data-width="compact"])`, tablet starts at 600 px, `client/src/lib/widthClass.ts`), a control is painted at its mouse size and keeps an invisible touch area of at least 44 px. Phone widths and mouse devices do not change at all.

## Operator decisions (22 December 2026, on the before/after pictures of draft 2bb274cc6)

- D-1 The draft is released ("Sonst gut").
- D-2 File tree rows are 32 px high and the row itself is the touch area; they carry no 44 px area (two 44 px areas on a 32 px pitch would overlap).
- D-3 Pills and tabs use the mouse font size (13 px) on a tablet.
- D-4 Text fields keep 16 px font and 44 px height on touch, except the chat's message field (D-6).
- D-5 Chat: the send button (and the stop button beside it) sits at the bottom of the field row, not at the top.
- D-6 Chat: the text of the message field is still too large; it gets the mouse size.
- D-7 Chat: the user's bubble has less rounded corners.
- D-8 Info panel: the line "Connects with your next message · Connect now" is smaller.

## Requirements

- T-1 **One mechanism.** `client/src/styles/touch-tablet.css` (draft) is the single place for the tablet rule: buttons and links keep the global transparent 44 px area of `touch.css` and only their painted size goes back to the mouse size; tabs, segments and switches get one shared vertical `::after` area of 44 px that changes no layout. No per-screen copies; no component logic.
- T-2 **Control families** (painted height on a tablet, before to after): filter pills 44 to 32 with 13 px font; title bar tools 44 to 36 (icon tools 36 by 36); task header project chip, Shiplog and menu trigger to their mouse sizes; tabs Mission, Chat, Files, Info 44 to 32 with 13 px font; segments 44 to 32; switches 51 by 31 to 36 by 22; file tree rows and their menu button 44 to 32 (D-2); artifact rows to their mouse height; output rows of the info panel 44 to 32.
- T-3 **Touch areas.** Every changed control except file tree rows still answers a touch within 44 px in height; two neighbouring areas never overlap in a way that sends a tap to the wrong control. Where pills can wrap onto a second row, the row gap keeps the areas apart.
- T-4 **Text fields** (D-4): inputs, selects and textareas keep a computed font size of at least 16 px and their 44 px height on touch, with one exception:
- T-5 **Chat message field** (D-6): on a tablet the message field uses the mouse font size (14 px). So that iOS Safari does not zoom the page when the field is focused, the page's viewport setting gets `maximum-scale=1` on iOS and iPadOS only (set at runtime from the same place that writes `data-input`; pinch zoom stays available there, and no other platform loses zoom). The phone keeps 16 px.
- T-6 **Chat send button** (D-5): send and stop are aligned to the bottom of the field row at every width and input kind; with a one-line field they look as today, with a field of several lines they stay beside the last line.
- T-7 **Chat user bubble** (D-7): corner radius 10 px (from the current value), every width, light and dark.
- T-8 **Connect line** (D-8): the line under the Remote Control switch and its "Connect now" action use the card's small text size (12 px) on a tablet; "Connect now" keeps a 44 px touch area in height.
- T-9 **Browser tests measure the touch area.** Specs that assert a painted box of 44 px at tablet width on touch (`117b-task-detail-rotation`, `118-inbox-devices`, and `112-touch-foundations`, `116b-board-touch-sizes` where affected) assert the touch area instead (control box united with its `::before`/`::after` area); their titles and tags stay.
- T-10 **Proof.** The `tablet-touch` Playwright project gets a spec that measures, per control family, painted height, font size and touch area at 820 px, and proves at 390 px that Board and a task page are unchanged. Test data makes the Inbox pills and the info panel's output rows render.
- T-11 **Docs.** Convention note (`conventions.md` § Convention Updates): the tablet rule and where it lives; guard note for the 16 px floor of text fields and its one exception.

## Out of scope

- Phone layout, desktop layout.
- Fonts of text fields other than the chat's message field.
- The Board/List switch in the header and the watcher wizard (left as today in the draft).
- Org pages beyond what the shared classes carry.

## Spec Impact

- **Classification:** modify
- **MODIFY:** FR-01.38 (two criteria change: title bar tools are 36 px painted on a tablet with a 44 px touch area; the 44 px touch area gets the file tree exception; new criteria for the tablet rule), FR-01.86 (new criteria: message field font on a tablet, send button position, bubble corners, connect line).

## Affected Boundaries

n/a: styles and one viewport attribute; no serialized format.

## Verification

Client vitest; `tablet-touch` Playwright project; the changed touch specs; visual delivery review with tablet states added to desktop and phone; before/after pictures. Device check by the operator on a real iPad: focusing the message field must not zoom the page (Chromium cannot show this).

## Risks

- iOS focus zoom: `maximum-scale=1` is the known remedy and cannot be proven in Chromium; if it fails on the device the message field goes back to 16 px (one rule).
- Visual regression baselines (Linux only) shift for tablet states if any exist; phone and desktop baselines must not move.
- Smaller painted controls with invisible areas: overlap of areas in dense rows is the failure to look for.

## Amendments after the plan reviews (22 December 2026)
- The promise "phone and mouse do not change" covers the density rule. Two chat changes apply at every width and input kind on purpose: send and stop sit at the bottom of the field row (T-6) and the user bubble has 10 px corners (T-7).
- The row exception covers the file tree (with its menu button), the output rows of the info panel and the artifact rows: 32 px high, the whole row is the touch area. Confirmed by the operator.
- Stacked switch rows keep a 44 px pitch; only the painted switch shrinks.
- A phone held sideways stays a phone: the tablet rule needs the smaller screen side to be at least 600 px.
- The viewport limit for the 14 px message field applies only on an Apple tablet and only while the field has focus; the original viewport value is restored on blur. The operator's device check covers both "focus does not zoom" and "pinch zoom still works", in Safari and in the installed app; if either fails, the field returns to 16 px and the limit is removed.
- Touch areas are proven by hit-tests, not by geometry alone.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** revise; the mechanism is right, but stacked rows at a 32 px pitch with 44 px areas send taps to the neighbour.
- **Findings:**
  - correctness, high, accepted: output and artifact rows take the file tree treatment, the row is the area (H1; operator confirmed the wider exception).
  - correctness, high, accepted: stacked switch rows keep a 44 px pitch (H2).
  - scope, medium, accepted: a phone held sideways is excluded from the tablet rule (M1).
  - accessibility, medium, accepted: viewport limit only on an Apple tablet while the field has focus; pinch zoom is part of the device check (M2).
  - layout, medium, accepted: shared switch-row padding no longer tightens rows below their mouse size (M3).
  - layout, medium, accepted: title bar search field made coherent with its frame (M4).
  - maintainability, medium, accepted: title bar icon tools are covered by a shared class or a walking test (M5).
  - low, accepted: vertical-only areas for title bar tools with a horizontal hit-test; draft comment corrected; baseline risk restated.
  - low, disclosed: the displaced "off" knob of switch inputs on a phone is measured and reported, not changed here.
- **Known limitations:** tablet width has no visual baseline; the measuring spec is its only guard.
- **Status:** 8 fixed, 1 disclosed

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** approve; one tablet scope on the existing touch mechanism is the smallest thing that solves it.
- **Findings:**
  - completeness, medium, accepted: areas proven by hit-testing, clipping ancestors checked.
  - completeness, medium, accepted: the two all-width chat changes are named as deliberate.
  - smallest-option, medium, accepted: viewport change narrowed to tablets and to focus.
  - completeness, low, accepted: the file tree's menu button is part of the row exception.
  - complexity-cost, low, accepted: the two stylesheets cross-reference each other; the brief understated the standing cost (a second touch stylesheet that must follow the first).
- **Known limitations:** none
- **Status:** 5 fixed

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-22-tablet-density/architecture_brief.md`
- **Verdicts:** glm=revise · openai=revise
- **Smallest thing that would do (per reviewers):** the stylesheet as proposed, without the viewport change (message field stays at 16 px).
- **Findings:**
  - glm, medium, accepted-and-fixed in part: the viewport limit is set only while the message field has focus, not for the page lifetime.
  - openai, medium, rejected-with-reason: keep the field at 16 px. The operator asked for the smaller text in the message field twice; the fallback to 16 px stays one rule and is taken if the device check fails.
- **Reconciliation:** the plan had rejected lowering the global touch sizes (it would shrink the phone). No reviewer proposed that. Decision: build as proposed with the narrowed viewport rule.

## External Plan Review
- **Verdicts:** glm=revise · openai=revise
- **Accepted and built:** pairwise overlap assertions and coordinate taps that assert which control reacts (glm 1, 3; openai 1, 2); send and stop alignment asserted at three widths and input kinds (glm 2); the viewport rule's moment and scope specified (glm 4; openai 3); stacked rows with their own action checked per family (openai 1).
- **Disclosed:** on a hybrid device the input kind can flip mid-session and the sizes follow live (glm 5).

## Operator decisions after the build rounds (22 and 23 December 2026)
These replace the lines above where they differ (D-5, D-7, T-6, T-7, the two notes on the chat changes and on the row exception).
- **User bubble:** the 10 px corners were "too square"; the bubble keeps the radius it had before this run (16 px). D-7 and T-7 are withdrawn.
- **Message box controls smaller at every width and input kind** (reference: the Claude and Codex desktop apps): send and stop 28 px, model pill and mode pill 26 px high with 12 px text, plus 28 px with a 16 px icon; on touch each keeps a touch area of at least 44 by 44 px and the areas do not overlap.
- **Send and stop** end the bottom row of the message box, beside plus and the two pills, at every width (replaces "bottom of the field row").
- **Row exception:** file tree rows and output rows are 32 px high and the row is the touch area. Artifact rows are NOT forced to 32 px: they hold two or three lines (measured 54.6 to 71.4 px at 1180 px), so they keep their height and the whole row is the touch area. Decided by the main session under the operator's standing word for the night ("decide and report"); reported to the operator.
- The criterion "output and artifact rows have the height they have with a mouse" is withdrawn; it contradicted the row exception.

## External Code Review
- **Reviewed commit:** `8eaa9b8b7`. **Verdicts:** openai revise, glm revise.
- **Accepted and fixed (`36bbe660e`, `cbd05e3b8`, `e11a5ed79`, `e02e00022`):** a pill narrower than 44 px let its touch area reach into the neighbour's; a pill is now at least 44 px wide on touch and a hit test sweeps every state of the bottom row, also beside "Cancel start" (openai, medium). The viewport limit of the Apple tablet follows the tablet scope while the field stays focused, both ways (openai, medium). Stale comments on the bubble, the field row and the touch helper corrected (glm, low).
- **Checked, no change needed:** the specs `112-touch-foundations`, `118-inbox-devices` and `116b-board-touch-sizes` named in T-9 are unaffected: the first runs on phone and mouse only, the second already measures the touch area by tapping outward from the centre, the third pins controls that were 32 px painted before this run (glm, medium). `data-screen` is written in the same layout effect as `data-width`, before the first paint, and `data-input` is unset before it, so no frame shows tablet density on a phone held sideways (glm, low).
- **Rejected:** "the convention note is missing" (openai, glm): it is in `.shipwright/agent_docs/conventions.md`; the review diff was limited to `client/`. Logging when no viewport element exists (glm, low): the element is static in `index.html`.

## Spec Review, first pass
- **Reviewed commit:** `8eaa9b8b7`. **Verdict:** reject, two leftover rules for artifact rows (a one-line row shrank below 44 px; the selected row lost its accent bar). Both rules are deleted in `36bbe660e`; an artifact row is at least 44 px, its own touch target, and keeps its accent bar.

## Code Review, first pass
- **Reviewed commit:** `5880d3354`. **Verdict:** pass, six low findings, all fixed in `1308ea032` and `140ee26bd`: the "show more" button under the output rows is 44 px high on a tablet, so its touch area no longer covers the last output row (overlap confirmed in the browser before the fix); a test restores the view in `finally`; the row edge check compares by row name at both edges; two tests of this run renamed to what they prove; an unused export and measuring leftovers removed; a stale header comment corrected.

## Doubt Review
- **Reviewed commit:** `7344ad70c`. One medium and three low doubts, none showing a tap that reaches the wrong control. All four fixed in `2592382d3`, `60819ede9`, `a9562d2e5`:
  - (medium) The two joints of the feature had no guard that runs in CI. Added unit tests: `MainLayout` writes `data-screen` (phone held sideways, tablet); the chat field limits the viewport on focus and restores it on blur; text fences for the "show more" height and the switch knob.
  - (low) `data-screen` is read again on resize and orientation change, so a foldable does not keep a stale value.
  - (low) The field's height is measured again when the tablet scope changes, so a draft of several lines is not cut off when the font switches between 14 and 16 px.
  - (low) The Ship's Log buttons "New" and "Open board" are 36 by 36 in their icon-only states on a tablet (reproduced at 44 by 36 before the fix), with the touch area kept.

## Visual Review

First pass rejected the scope: no picture showed a running turn with the stop button. A fourth screen (running turn with a three-line draft) was added; second pass approved. The capture has a desktop and a phone viewport only, so the tablet rules are not pictured; the tablet-touch browser tests carry them. Non-blocking note, not changed: the stop button is about 30 px wide by 28 px high because of its padding.
