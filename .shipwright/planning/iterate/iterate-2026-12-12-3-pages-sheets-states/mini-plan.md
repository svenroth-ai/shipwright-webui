# Compact route, sheet and state consistency

## Decision
Reuse the existing list surfaces, form sheets and swipe component. Separate phone implementations would duplicate focus, dismissal and action logic. No new function, route, field, dependency, or state store. The desktop arrangement and existing switch geometry stay unchanged.

1. Use one opaque empty panel for Inbox and Triage. Keep other route states distinct. Reuse the solid reading ground for compact Settings, Diagnostics and More. Remove the painted header edge, not the photo.
2. Normalize compact form footers and touch label styling using existing wrappers. Darken the neutral dialog-only tracks and project strip; retain white selection with a dark inset outline and separate keyboard focus. Preserve system highlight in forced colors.
3. Bound the measured width of the existing trailing Inbox action strip at two thirds of the row on compact. Do not add an action or execute one on release. Preserve labels, hit targets and all choices.
4. Use card state words for filters, retain already unnumbered loading states and project swatch ring, align the task route navigation and translate editor strings. Keep the CLI link together on the phone.

## Shared files added during verification
- `client/src/components/shell/useHeaderFit.ts` (`--extra`): the project-scoped creation dialogs could not be reached consistently at 820 px touch because the header reacted to its own height changes. Base and candidate alternated between 92 and 134 px at the same 732 px available width. Observe width changes without feeding back the measured height; still refit on content, font, or search changes. This is an access prerequisite for FR-01.38, not the tablet layout redesign in Unit 4. No acceptance criterion changed.

- `client/src/components/common/SwipeRow.tsx` (`--extra`): while an action strip is mounted, observe its width and the row width; the existing measured offset otherwise stays stale when resizing inside the same layout mode. This preserves the compact Inbox bound without changing the shared gestures, action ordering or execution. Verify the untouched Triage journeys as well as Inbox.

- `client/src/components/shipslog/ScopedIteratePromptbox.tsx` (`--extra`): the visual reviewer found that the equal-width phone footer clipped its original long start label and collapsed its Play icon. Keep the action and its pending text; use a shorter visible label and a non-shrinking icon. Assert that both fit inside the existing button.

## Verification
Run the isolated browser across 390 touch, 820 touch, 1180 touch and mouse, and 1440 mouse. Cover every named phone form and Settings section; measure footer/button geometry and field labels. At 390 require a third of the row visible and all revealed actions inside the panel, with no write, navigation or dialog after release. The existing row action sheet remains the independent route to every action. Measure both text states and the strip against their backgrounds, the dark selection edge against both neighbouring surfaces, and keyboard focus against the surface it touches. Test system highlight and focus together. Keep the existing switch geometry checks. Exercise delayed Inbox and Triage requests and the phone board/Markdown states. Then run canonical full verification, browser evidence, independent visual review and finalization. Do not regenerate baselines outside the configured Linux workflow.
