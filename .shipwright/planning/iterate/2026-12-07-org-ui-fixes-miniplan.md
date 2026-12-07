# Mini-Plan: org-ui-fixes (run_id iterate-2026-12-07-org-ui-fixes)

## Files
- edit `client/src/pages/AssistantPage.tsx` - import `ships-log.css` + `ships-log-docs.css`
- edit `client/src/components/org/assistant/*` - whatever the guard test reports
- new `client/src/test/lazy-route-stylesheets.test.ts`
- edit `client/src/pages/OrgPage.tsx` - `actionsClassName="chrome-dark-controls"`
- edit `client/src/components/external/WatchedByControl.tsx` (+ test) - chip + Sheet menu
- edit `client/src/components/external/mission/MissionTopRow.tsx` - drop the mount
- edit `client/src/components/external/mission/MissionTabRow.tsx` - mount when width class is not compact
- edit `client/src/components/external/mission/MissionInfoPanel.tsx` - mount when compact and active
- new `client/e2e/flows/114-org-ui-fixes.spec.ts`

## Work breakdown
1. Guard test first (red on AssistantPage). It reads `router.tsx` for the lazy routes, walks each route's static
   import graph (lazy parts inside it get their parent's graph plus their own), collects the stylesheets
   imported along the way, and compares with the "anchor classes" (leftmost class of each selector) of every
   stylesheet NOT in `index.css`; anchors that a global stylesheet also defines are skipped.
2. Add the imports (green).
3. Org header class; unit test on the class, contrast measured in the E2E.
4. WatchedByControl tests first (chip label, menu items, choose, Nobody, hints, errors, nothing without
   Leadwright), then the component.
   - chip: button with eye icon, `aria-haspopup="dialog"`; pending shows "Setting..." / "Stopping..." without
     dimming below readable contrast.
   - menu: "Nobody" + one button per candidate "<name> (<stage>[, inactive])", `aria-pressed` marks the current
     one; a current watcher missing from the candidates is listed too. Picking the current one does nothing.
   - change error: `role="alert"` box under the chip on a solid surface, dismissible.
5. Move the mount (tab row / Info), unit tests for both widths.
6. E2E + screenshots at 390x844 touch and 1440x900 mouse, Opus visual review (max 3 rounds).

## Data model
none.

## Test strategy
Vitest for component and guard; Playwright on the isolated stack with a seeded Leadwright state for all three
screens (mouse, touch, keyboard).

## Alternative approach (rejected)
Move `ships-log*.css` into `index.css`. Rejected: it undoes part of the route split for one consumer and does
nothing against the next occurrence of the same mistake.
