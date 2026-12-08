# Sub-iterate 9: Settings, Diagnostics, More (medium)

Web application (React). Requirement: responsive tablet and phone layout.

## Scope
Settings: only today's cards; on the phone a list that opens one card per page, a
control below its help text instead of beside it; task states as light rows with
hairlines inside one card, the colour dot showing the chosen colour. Diagnostics and
More: general improvements and the phone layout. Also: the root route gets an error
element (existing error screen component), because a crash in the app shell otherwise
renders unreadably on touch devices.

## Rules
- Desktop keeps today's arrangement; only spacing, control sizes, readability change,
  plus what this scope names.
- Tablet is the desktop look with touch sizes.
- Redesign, not new features. No new server route and no new API field.
- The same element looks the same everywhere: reuse existing components.
- prefers-reduced-motion: every screen renders its full state without entrance animation.
- New layout code goes into files of 300 lines or fewer.

## Acceptance criteria
- At 390 px in Settings every control's top is below its help text's bottom.
- No Settings input is below 16 px on touch.
- Every Settings card of the desktop page can be opened at 390 px and left again with Back.
- Touch: no target below 44x44 px, no text below 12 px; no horizontal overflow.
