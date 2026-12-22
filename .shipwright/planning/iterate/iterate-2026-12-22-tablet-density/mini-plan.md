# Mini-plan: tablet density (iterate-2026-12-22-tablet-density)

Spec: `.shipwright/planning/iterate/2026-12-22-tablet-density.md` (T-1 to T-11).

## Approach
One stylesheet, `client/src/styles/touch-tablet.css`, scoped to
`html[data-input="touch"]:not([data-width="compact"])`, loaded after `touch.css`.
It lowers the painted size of the control families and keeps the 44 px touch
area through the existing pseudo-element pattern. Phone and mouse are untouched.

## Slices
1. Control families (pills, title bar tools, header chips, tabs, segments, switches, file tree, artifact and output rows).
2. Touch areas: no overlap between wrapped pill rows; file tree rows are their own area.
3. Text fields keep 16 px and 44 px; the chat message field uses 14 px on a tablet, with `maximum-scale=1` set at runtime on iOS and iPadOS only.
4. Chat: send and stop at the bottom of the field row, user bubble radius 10 px, small connect line in the info panel.
5. Browser tests: new `tablet-touch` spec with measurements at 820 px and phone proof at 390 px; existing specs assert the touch area instead of the painted box.
6. Docs: convention note.

## Alternative rejected
Lowering the global touch sizes in `touch.css` for every touch device: it would
shrink the phone, which the operator wants unchanged.

## Risks
- iOS focus zoom below 16 px: handled by the viewport rule, needs a check on a real iPad.
- Linux-only visual baselines at tablet width: listed by the builder, regenerated through the documented flow if any move.
