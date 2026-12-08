# Markdown editor on the phone: a CSS layout over one component tree

Run-ID: iterate-2026-12-08-4-md-editor. FR-01.38, campaign mobile-app unit 4.

## Decision

The editor keeps one component tree on every size. Stylesheet rules
(`styles/md-editor-touch.css`) turn the dialog into a full-screen sheet for a
finger on a narrow or low screen: text, then the formatting rows (scrolling
sideways), then the buttons. With the soft keyboard open the dialog follows the
visible viewport (`useKeyboardViewportFit`, now also on `/preview`). Only class
names and the title text differ between layouts, so turning the device never
remounts the editor and typed text survives. With a mouse nothing changes.

Media queries are used instead of the `html[data-width]` attribute, because
`/preview` is outside the app shell. `usePhoneEditorLayout` repeats the query for
the title bar; a unit test keeps both in step.

## Departures from the prototype

- Full screen instead of a sheet with a top gap and drag handle; no drag to
  close, so unsaved text cannot be swiped away.
- Rich editor, formatting rows and the two steps "Review changes" then "Save"
  stay (the prototype shows a plain text field with one Save).
- Title bar padding is the shared sheet bar's.
- Tablets keep the desktop dialog with finger-size controls.

## Review dispositions

- Spec review 1 rejected a page-own button look; fixed with the shared
  `.btn-primary` / `.btn-outline`, plus a shared `.btn-outline--danger`.
- Code review: wrapper indentation fixed; CSS `order` differing from DOM order
  accepted (a second DOM order would remount the editor); caching the
  MediaQueryList rejected (same pattern as `lib/widthClass.ts`).
- External plan and code review: landscape, narrow mouse window, notices at
  390x500, visual viewport case and Save position fixed. German toolbar and table
  labels were there before and translating them changes the desktop: left for the
  owner.

## Self-review

All seven items pass. No serialized format changes.

## Confidence calibration

Two probes on the running app: the stylesheet and the hook agree at 599/600 px
width and 500/501 px height; typing at the end of a 120-line file at 390x500
stays above the formatting row (0.2 px rounding). No finding.

## Known limits

Link and image still use the browser's own prompt. The system back gesture
discards unsaved rich edits, as before. Behaviour on a real Apple phone is the
owner's check.

## Fix round 1 (visual and doubt review)

- On touch, changed text is only discarded after a question (new
  `common/ConfirmDialog`; the app had task-specific confirm dialogs only). A
  mouse closes as before; the system back gesture is unchanged.
- The toolbar's group dividers trail their group, so a wrapped line never starts
  with one; spacing is unchanged.
- A conflict keeps its message with the keyboard up on a sideways phone; on
  tablets the notices scroll and the text keeps 96 px.
- Table-row label and learnings block line up at 16 px; a test holds the
  follow-up media queries to the phone breakpoints.
- Not changed: the focus ring stays off in the document also with a hardware
  keyboard on a tablet. The caret marks the focus there, as on the desktop; the
  buttons around it keep their ring.

## Fix round 2 (visual review)

- The discard question follows the prototype's confirm: the shell's bottom sheet
  on a phone, a centred dialog with the same title bar wider. FormDialog does not
  fit: its sheet has no handle and its header carries a subtitle and a line.
- A toolbar divider that would end a wrapped line is made invisible
  (`useLineEndDividers`); one row looks as before.
- Accepted as before this unit: rich mode has no prompt when the page unloads, a
  task switch drops unsaved rich text, and so does the system back gesture.
