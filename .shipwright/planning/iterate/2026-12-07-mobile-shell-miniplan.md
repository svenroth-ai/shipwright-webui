# Mini-plan: mobile shell (run_id iterate-2026-12-07-mobile-shell)

## Files
New: `client/src/lib/widthClass.ts`, `hooks/useWidthClass.ts`, `components/shell/{TabBar,HeaderSearch}.tsx`,
`components/shell/useHeaderFit.ts`, `components/common/{Sheet,SegmentedControl,UndoToast}.tsx`,
`lib/undoToast.ts`, `pages/MorePage.tsx`, `styles/shell.css`, `e2e/flows/113-mobile-shell.spec.ts`.
Edit: `layouts/MainLayout.tsx`, `components/sidebar/SidebarNav.tsx` + item, `components/common/PageHead.tsx`,
`pages/TaskBoardPage.tsx`, `pages/TriagePage.tsx`, `router.tsx`, `components/command/{CommandPalette,CommandCenter}.tsx`,
project card action menu, `styles/{touch,safe-area,keyboard-fit}.css`.
Delete: `MobileTopBarSlot` (+test), `BoardSearchInput`, `TriageSearch` (replaced by HeaderSearch).

## Work breakdown (each step test-first)
1. Width classes: constants + `useSyncExternalStore` hook; shell writes `data-width`/`data-input` on `<html>`.
   Test: boundaries 599/600/1199/1200, coarse pointer, CSS-vs-TS number guard.
2. Navigation: TabBar as a flex row at the bottom of `<main>` (hidden on `/tasks/:id` and with the soft keyboard up),
   More page and route, rail default (medium or touch; session choice), Org under Projects, drawer removed.
3. Header: PageHead slots lead / tools / end(+search); HeaderSearch (debounced, Escape clears + closes, stays
   open while the query is non-empty); Board and Triage opt in; useHeaderFit with data-fit levels.
4. Sheet on Radix Dialog (compact: bottom sheet, half/full detents, drag to close; wide: panel, anchored
   popover or caller's own dialog class). Palette and project card menu use it.
5. SegmentedControl, undo toast (store + region mounted once in the shell).
6. xterm exclusion in touch.css.

## Component hierarchy
MainLayout > [SidebarNav (>=600)] + main > [safe-top] banner, SceneBackdrop(Outlet > PageHead > HeaderSearch), [TabBar (<600)]; ToastRegion.

## Data model
None. Counts come from the hooks MainLayout already calls.

## Test strategy
Vitest per new unit; update MainLayout/SidebarNav/TriagePage tests; E2E 113 covers AC1-AC10 against the
isolated stack; update specs 90 / 90c / A20 / mobile-work-mode that drive the removed drawer; run the visual suite to
know which baselines move (regenerated in Linux CI flow only).

## Alternative approach (rejected)
Port the prototype's imperative `Shell.setHead(cfg)` as a context that renders one global header for every
screen. Rejected: every screen would have to be rewritten against it (campaign work), and desktop output
would move; extending the existing shared `PageHead` reaches the same behaviour with opt-in per screen.
