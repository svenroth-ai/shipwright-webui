# Iterate Spec: chat-colours

- **Run ID:** iterate-2026-12-20-chat-colours
- **Type:** feature (look of an existing screen; Spec Impact MODIFY on FR-01.86)
- **Complexity:** small (classifier: small; one stylesheet, one small hook, two label functions, markup of one line; no server change)
- **Status:** done
- **Series:** native-chat feature, after unit 4 (PR #782). Serial iterates, one PR each.

## Goal

The task chat looks like the approved design draft: dark by default, in the palette of the Mission tab's activity card, and with a light variant that has graded surfaces. Only what the user typed is a bubble, and it is neutral grey, never green. Tool and command lines are small grey text without a leading dot. Teal is used only where it means something. The model pill names the version.

## Design reference (approved by the operator on 20 December 2026)

`.shipwright/planning/iterate/iterate-2026-12-20-chat-colours/design/chat.html` with its four pictures (`entwurf-{dark,light}-{desktop,handy}.png`). Its two token sets are the source of the values below; the build mirrors them, it does not invent others.

| Role | Dark | Light |
|---|---|---|
| reading ground | `#131110` | `#f4f2ee` |
| header band and dock | `#131110` | `#ebe8e3` |
| cards, message box | `#1a1817` | `#ffffff` |
| ink / body / muted / faint | `#f2f0ec` / `#d9d6d0` / `#a9a39b` / `#8f8981` | `#1c1917` / `#292524` / `#57534e` / `#6b645d` |
| line / strong line | `rgba(255,255,255,.14)` / `rgba(255,255,255,.24)` | `#e7e5e4` / `#d6d3d1` |
| control border (box, pills, Deny) | `#6f6b67` | `#85807a` |
| accent / link | `#5fc9b4` / `#7fdcca` | `#0e7a6b` / `#0b6355` |
| user bubble | `#2a2725` | `#d3cdc4`, visible border |
| primary button (bg / text) | `#5fc9b4` / `#0c1a17` | `#0e7a6b` / `#ffffff` |
| code block (both variants dark) | `#0b0a09` | `#1c1917` |
| inline code ground | as in the draft | `#e9e6e1` |
| error | `#f08772` | `#b42318` |

## Acceptance Criteria

1. Given the appearance setting resolves to dark (the default), when a task is shown as a chat, then the reading area, the header band of the chat card, the dock, the cards and the message box use the dark values above, in the "Files & Chat" tab, in the Mission tab's middle and on the phone.
2. Given the appearance setting resolves to light, then the same places use the light values: reading area, dock and header are graded greys, and only the cards and the message box are white.
3. Given the user changes the appearance in Settings, or the system or Claude theme changes while the setting follows it, then an open chat changes its colours without a reload and without losing the text being typed, the reading position or the connection.
4. Given a message of the user, then it is a neutral grey bubble with ink-coloured text in both variants; no message is drawn in the accent or primary-button colour.
5. Given a group of tool calls, then its line is small muted text with a chevron to expand it and has no leading dot; a running group is still recognisable as running, and a failed group is shown in the error colour.
6. Given a reply with a code block, then the block is dark in both variants, has a visible border and keeps its Copy control; inline code and links are readable in both variants.
7. Given the message box, then the plus and the microphone are icons of 20 px in a 32 px target (44 px on touch), the two pills show no arrow, the send button is 36 px (44 px on touch), and Deny and Allow are 44 px high with a 12 px gap.
8. Given a model reported by Claude, then the model pill shows family and version (for example "Sonnet 5.5"), derived from the reported id; an id that does not fit the pattern is shown by its family name or as it is; no list of versions exists in the code.
9. Given both variants, then every text colour reaches 4.5:1 against its ground and the border of the message box, the pills and Deny reaches 3:1 against its ground; a test computes this from the stylesheet's values.
10. Given a task shown as a terminal, then nothing changes: no chat style is applied to the terminal, the Mission feed or any other page.

## Assumptions

1. The chat follows the existing appearance setting of the terminal (Settings, Terminal, "Appearance": auto, system, light, dark) and resolves it the same way (`lib/terminalAppearance.ts`, `lib/terminalPrefs.ts`). No second setting. The setting's label or help text says that it also applies to the chat.
2. The chat carries its own token set, scoped to the chat's elements by an attribute (`data-chat-appearance="dark" | "light"`), so it does not depend on the card's tokens and nothing outside the chat changes. The card around the chat (header band, card ground) follows through the same attribute on the card.
3. The reading column is 700 px wide at most (the draft), for feed and dock.

## Engineering criteria (binding for the build)

- E-1 All colours of the chat are custom properties in ONE place in `client/src/styles/chat.css` (two blocks, dark and light); rules use the properties, never a literal colour. Split the stylesheet if it passes 300 lines.
- E-2 One small hook resolves the appearance and re-resolves on the same four signals as `useTerminalAppearance` (Claude-theme fetch on mount and focus, same-tab change event, `storage` event, `prefers-color-scheme`). Reuse the existing functions; do not copy their logic. Without `matchMedia` or storage it resolves as the existing resolver does.
- E-3 The attribute is set on the chat pane, on the card that holds it in both places (centre card and Mission place), and on everything the chat portals outside the card (the model and mode menus on the menu layer). A portalled menu must not fall back to light on a dark chat.
- E-4 Only `components/external/TaskCenterPane.tsx` imports from `components/chat/` (fence test stays green). The hook lives where both the card and the pane can use it without breaking that fence.
- E-5 The running state of a tool group needs no dot: use the existing pulse on the text or the chevron under `prefers-reduced-motion: no-preference`, and a static, visible difference under reduced motion (for example the word in ink instead of muted). Never hide content behind motion.
- E-6 `modelLabel` derives the version from the id by pattern (family, then digits: `claude-sonnet-5-5` and `claude-sonnet-5-5-20261001` give "Sonnet 5.5"; `claude-opus-5` gives "Opus 5"; `sonnet` gives "Sonnet"; a date suffix of eight digits is not a version). `modelChecked` and the menu keep working by family. Tests cover each form.
- E-7 Contrast test: parse the two token blocks from the stylesheet, compute WCAG ratios for the pairs named in AC 9, fail below the threshold. The bubble against the ground is deliberately weak (about 1.3) and is not tested as text.
- E-8 Focus stays visible on every control in both variants (focus ring with 3:1 against its ground). Pressed and disabled states stay distinguishable.
- E-9 Code highlighting inside the chat's code block uses colours that read on the dark block in both variants.
- E-10 Touch targets stay 44 px on touch and phone; the existing rules at the end of `chat.css` keep holding.
- E-11 Browser flow: one spec that opens a chat task with the scripted CLI in dark and in light (set the stored preference before load), asserts the attribute and the computed colours of ground, bubble, message box and a tool line against the token values, the absence of the dot and of the pill arrows, and a live switch of the preference without reload keeping typed text. Runs on the chromium and the phone project.
- E-12 Existing chat specs and unit tests stay green; update only assertions that name the removed dot or arrow.

## Out of Scope

Layout changes beyond the draft, the terminal's own colours, a separate chat appearance setting, the Mission feed, Codex.

## Confidence Calibration

- **Boundaries touched:** the `localStorage` key of the appearance preference and the Claude-theme endpoint the terminal already calls, both read only.
- **Empirical probes run:** the browser flow reads the computed colours of ground, dock, card, header band, bubble, tool line, link, code block, table header and headings in dark and in light, at desktop, tablet (900 px) and phone width, and in the Mission place; a live switch of the preference keeps typed text and scroll position. Finding: after the first build a plan card and table headers kept light colours on the dark chat (code review round 1); fixed.
- **Test Completeness Ledger:** ten behaviours, all tested (`.shipwright/runs/iterate-2026-12-20-chat-colours/ledger.json`); 0 untested-testable.
- **Confidence-pattern check:** depth: two code review rounds on Opus, the second without a high or medium finding. Breadth: every place the chat draws (pane, card, header band, portalled menus, Mission place, notice, loading line) is on chat tokens; a fence test refuses a literal colour in `chat.css`.

## Reviews

- **Code review round 1 (5b6cda8da):** two high (plan-card Markdown and table headers stayed light on a dark chat), four medium (header-band focus and tablet ground, queued-bubble opacity, keyboard highlight in menus and the command list, contrast-test coverage), six low. All twelve fixed (d18dc92c7, 6d4aaf1d6, 4fff5938c).
- **Code review round 2 (4fff5938c):** pass; two low, both accepted below.
- **Spec review (4fff5938c):** pass.

## Departures from the draft (accepted)

- Small text is 12 px, not 12.5 px: the repo allows the sizes 12, 14 and 16 only.
- Code highlighting keeps the app-wide dark theme instead of the draft's three colours.
- The narrow-screen model label stays the family name; the full pill carries the version.
- The token blocks live in `chat-tokens.css`, imported before `chat.css`, not inside `chat.css` (E-1 by intent: one place, two blocks).
- The accent on the light dock is 4.28:1; it is used there as a border only (3:1 tested) and as text only on the card (4.5:1 tested).

## Accepted findings (judgement calls for the operator)

1. When a task flips from terminal to chat without a reload and the appearance changed in between, the chat card paints the old palette for one frame.
2. The colours of a plan card's Markdown, the highlighted menu and command item and the view-changed notice are proven by tests on the stylesheet text, not in a browser.
3. Setting the feed's scroll position from code can be undone by the feed's own auto-scroll (seen in about one of four test runs; a real wheel scroll is stable). Not caused by this unit; a candidate for its own check.
