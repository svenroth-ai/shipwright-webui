# Mini-plan: touch foundations

run_id: iterate-2026-12-07-touch-foundations

## Premise
All five fixes are presentation only and can live in stylesheets, tokens and class names.

## Files
- new `client/src/styles/tokens-touch.css` - safe-area and scrollbar tokens.
- new `client/src/styles/touch.css` - `pointer: coarse` rules (input size, hit areas).
- new `client/src/styles/safe-area.css` - left/right insets for shell, drawer, fixed surfaces.
- new `client/src/styles/scrollbars.css` - replaces the scrollbar block in `index.css`.
- edit `client/src/index.css` (imports, em-based sizes get a 12px floor).
- edit ~120 components/stylesheets: font sizes below 12px raised to 12px.
- edit ~30 dialog class names: width capped by `--safe-w`.
- edit `client/src/styles/type-scale.test.ts` (floor guard incl. CSS).
- new `client/e2e/flows/112-touch-foundations.spec.ts` + helper.
- edit `.shipwright/planning/01-adopted/spec.md` (FR-01.38 criteria).

## Work breakdown
1. E2E measurement spec first (red): text size, input size, hit area, inset, scrollbar colour,
   per screen and viewport. Capture today's desktop input sizes as the AC4 reference.
2. Scale guard (red): fail on any size below 12px in TS/TSX/CSS.
3. Raise sizes at the source (mechanical replace), `max(12px, ...)` for em-relative sizes.
4. Input rule: `@media (pointer: coarse)`, 16px, not applied to fields already larger.
5. Hit areas: on `pointer: coarse` only, a centred transparent `::after` of at least 44x44 in
   `@layer base` (so component positioning and pseudo-elements win), plus `min-height/min-width`
   for fields that cannot carry a pseudo-element and for stacked rows whose areas would overlap.
   Fix what the spec reports, per component.
6. Safe areas: horizontal padding on `.app-shell` and the nav drawer; dialog widths capped by
   `--safe-w`; full-screen overlays and bottom sheets padded; existing top/bottom `env()` uses
   moved to the tokens (except `MainLayout.tsx`, out of scope).
7. Scrollbars: `scrollbar-width: thin` + `scrollbar-color: var(--sb-thumb) transparent` in
   `@layer base`; dark/photo surfaces set a light thumb, light cards inside reset it.
8. Visual baselines: regenerate through the Linux-only CI flow.

## Test strategy
Vitest source guard for the size floor; Playwright measurement spec for everything computed.

## Alternative approach
A single global override (`* { font-size: max(12px, ...) }` and a global `min-height: 44px`).
Rejected: the brief forbids it for type, it changes the drawn size of controls and it hides the
source of the small sizes.
