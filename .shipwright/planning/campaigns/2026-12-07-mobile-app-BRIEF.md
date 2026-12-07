# Campaign brief: the Command Center as an app on phone and tablet (`mobile-app`)

Date: 2026-12-07. Status: rev 7 (plan review, merged shell, device test of the
shell), campaign definition only, nothing built. Branch strategy: `serial`. Unit details:
`2026-12-07-mobile-app-UNITS.md` next to this file.

Start (only after section 2 holds):

    /shipwright-iterate --campaign mobile-app --autonomous

Precedence: where this brief and a unit disagree, this brief wins; where this
brief and the code disagree, the code wins and the unit records the gap.

## 1. Goal

The Command Center looks and works excellently on a desktop and feels like an
app on an iPhone and an iPad. The owner signed off a clickable prototype on
7 December 2026; the campaign implements it screen by screen on top of the
merged mobile shell.

## 2. Preconditions (verify before the first unit is claimed)

- Wave 1 `frontend-delivery-performance` is merged (PR #691: route splitting,
  the 400,000-byte first-load budget inside `vite build`).
- `touch-foundations` is merged (PR #690: 16 px inputs on touch, 12 px minimum
  text, safe areas, translucent scrollbars, 44 px targets).
- `mobile-shell` is merged (PR #693: width classes, tab bar, icon rail, sheet
  component, shared segmented control, header search API, undo toast; see
  section 8).

If one is missing, stop and report; do not rebuild it inside a unit.

## 3. Decisions that bind every unit

1. **Desktop keeps today's arrangement.** Only spacing, control sizes,
   readability, 12 px minimum text and translucent scrollbars change. A unit
   that moves or regroups something on desktop is wrong unless its unit text
   names that change.
2. **Phone gets the prototype's design**; **tablet** is the desktop look with
   touch sizes and the icon rail.
3. **Redesign, not new features.** Every control must map to a function the
   app has today. A function shown in the prototype that the code does not
   have is NOT built; record it in the unit result. A function the code has
   and the prototype lacks stays reachable (phone: overflow sheet). One
   exception, asked for by the owner after the device test: units 1 and 2 add
   collapsing and hiding of the Campaigns and Pipelines lanes (remembered in
   the browser, no server change).
4. **Accent teal** only for the one primary button per view, the active nav
   item, links and the focus ring. Launch stays green and Resume / Retry teal
   on cards, as today. No accent tints, no coloured top edges in Org.
5. **Triage and Inbox look:** dark project panels with a coloured top edge,
   each entry its own row card, actions on hover or keyboard focus in a
   reserved zone (mouse), behind a `...` button with an action sheet plus
   swipe actions (touch). Severity as a numbered circle with the word.
6. Shared primitives come from the shell (sheet, segmented control, header
   search, undo toast). A unit never hand-rolls its own. Primitives the shell
   does not have are built once in `client/src/components/common/`: the swipe
   gesture by unit 1, the row action zone and the scrolling pill row by unit 5.
7. `prefers-reduced-motion` is the owner's everyday state: every screen
   renders its current state (loading, ready or error) in full, without an
   entrance animation.
8. The first-load budget of wave 1 must keep passing; new screen code stays in
   its lazy chunk.
9. **A swipe never runs an action on release.** It only reveals buttons or
   changes the visible column.
10. **Same element, same UI.** A button, panel, card, row, chip, tab or
    segmented control, dialog or sheet, title bar or form field that exists
    elsewhere in the app is used as it is (the shared component or class).
    No page gets its own variant. This also builds the pages the prototype
    does not show.

## 4. Reference

The prototype is NOT in git and does not exist inside a worktree. Read it at
the absolute path `C:\01_Development\shipwright-webui\Spec\prototype-app\`
(read only; never copy its invented data, never ship its files):

- `app.html` with `?touch=1`, routes `#/board`, `#/task/tg`, `#/inbox`,
  `#/triage`, `#/projects`, `#/projects/harbor/log`, `#/org`, `#/settings`,
  `#/diagnostics`, `#/more`, at 390 x 844, 820 x 1180, 1180 x 820, 1440 x 900.
- `CONVENTIONS.md`, `DESIGN-BRIEF.md`, `IMPLEMENTATION-NOTES.md` (owner
  feedback the prototype does not show - binding), `_research/parity.md`
  (prototype versus real functions), per-screen files under `js/screens/` and
  `css/screens/`.
- The folder `_current/` holds screenshots of the real app with REAL data:
  look, never copy text from it into code, tests, specs or PRs.
- `briefs/mobile-app-campaign-*.md` in that folder are superseded drafts; the
  committed files under `.shipwright/planning/campaigns/` are the definition.

## 5. Per-unit proof (every unit with a screen)

- An E2E spec on the isolated stack for the unit's screens at 390 x 844 touch,
  820 x 1180 touch and 1440 x 900 mouse: the unit's flows work; no horizontal
  overflow; no clipped tab or chip label; on touch no target below 44 x 44 px,
  no text below 12 px, no input below 16 px; the last element of each scroller
  is above the tab bar.
- Playwright set-up: follow `client/e2e/flows/113-mobile-shell.spec.ts`, which
  runs in the `chromium` project and sets width and touch per block with
  `test.use({ hasTouch, isMobile, viewport })`. No new Playwright project. An
  existing phone spec that tests a layout the unit replaces is updated in that
  unit with the reason in the unit result, never deleted silently.
- Visual baselines exist for desktop only (1280 x 800). They are regenerated
  only through `.github/workflows/visual-baselines.yml`
  (`gh workflow run visual-baselines.yml --ref <branch> -f ref=<branch>`);
  never commit a baseline made on Windows. Commit only changed PNGs on the
  unit's "Baselines" list; any other changed file means stop and report. Phone
  and tablet are proven by E2E assertions, not by baselines.
- Keyboard pass on the unit's screens: every action reachable, visible focus.
- The unit result lists every prototype element not built (decision 3) and
  every deviation from the prototype, with the reason.

## 6. Checkpoints

The shell is checked by the supervising session and tested by the owner on
real devices before this campaign starts. The campaign then runs through. At
the end the supervising session compares every screen with the prototype at
390, 820, 1180 and 1440 and the owner tests on a real iPhone and iPad (include
the Markdown editor with the soft keyboard and the top bar of the installed
app); findings become follow-up iterates.

## 7. Hard rules for every unit

- E2E and visual runs only on the isolated stack (`npm run test:e2e`,
  `npm run test:visual`). Never open, restart or deploy the production WebUI on
  port 3847 or the owner's HTTPS origin; never register a service worker there.
- No new server route and no new API field (decision 3). If a unit seems to
  need one, stop and report.
- Never copy text or data from `_current/` or the prototype's `js/data*.js`.
- Never raise a `current` value in the bloat baseline. New layout code goes
  into new files of 300 lines or fewer (cohesive extraction by responsibility).
  Several page and card files are already over the limit.
- Shared surfaces: the New Task dialog (units 2 and 6), the More page (units 9
  and 11), header search (units 2, 6 and 8), the `triage-row` styles (units 5
  and 6). A unit that touches one re-runs the other unit's E2E spec.
- A failed precondition or an unexpected changed baseline: stop and report.

## 8. Shell API (as merged with PR #693; paths under `client/src/`)

- **Width and input:** `hooks/useWidthClass.ts` exports `useWidthClass()`
  (`compact` under 600 px, `medium` 600 to 1199, `expanded` from 1200) and
  `useInputMode()` (`touch` / `mouse`). Constants in `lib/widthClass.ts`; CSS
  keys on `html[data-width]` and `html[data-input]` (`styles/shell.css`).
- **Sheet:** `components/common/Sheet.tsx`, `<Sheet open onOpenChange title
  initialDetent="half"|"full" anchorRef? hideTitle?>`. Bottom sheet when
  compact, otherwise right-hand panel or anchored popover.
- **Segmented control:** `components/common/SegmentedControl.tsx`,
  `<SegmentedControl options value onChange label>`. No consumer yet.
- **Header search:** pass `search` (`HeaderSearchApi` from
  `components/shell/HeaderSearch.tsx`) to `components/common/PageHead.tsx`.
  Task Board and Triage already have it; units 2 and 6 keep it, unit 8 adds it.
- **Undo toast:** `showUndoToast({ message, onUndo })` from `lib/undoToast.ts`;
  `<ToastRegion/>` is mounted by the shell. Every toast has an Undo button. No
  consumer yet.
- **Tab bar:** `components/shell/TabBar.tsx`. There is no height token: the bar
  is a sibling below the page area in `layouts/MainLayout.tsx`, so screens add
  no bottom padding for it.
- **Already there, reuse:** the task card menu is an action sheet on the phone
  (`components/external/TaskCardActionSheet.tsx`); the More page is
  `pages/MorePage.tsx`; unit tests set a width with `test/viewport.ts`.
- **Still on the old 768 / 1024 breakpoints:** Task Detail, Mission and the
  wizard (`hooks/useIsCompactViewport.ts`). The unit that restyles one moves it
  to the width classes. A phone in landscape (844 px) counts as `medium`.

## 9. Visual review before every merge (every unit that changes the UI)

1. **Screenshots**, after the tests are green: every screen the unit changed and
   every new state (open sheet, collapsed lane), on the isolated stack with test
   data, at 390 x 844 touch, 820 x 1180 touch and 1440 x 900 mouse. Each shot
   comes from a fresh load of the screen's URL, not from navigating there.
2. **References**: the same screens of the signed-off prototype (section 4,
   screenshot `app.html` at the same widths). It is the only mockup; use no
   other. Where it has no such screen (assistant page, new assistant, Org
   sub-pages, Markdown editor), the reference is the unit text plus the look of
   the closest prototype screen (`#/org` for the Org pages).
3. **Folder** (not in git, never attached to a PR):
   `C:\01_Development\shipwright-webui\.shipwright\planning\iterate\campaigns\mobile-app\screenshots\<unit-slug>\`.
4. **Reviewer**: a fresh review subagent (review model tier) that gets only the
   screenshots, the references, the unit spec and section 3. It judges: matches
   the reference (a difference is fine only if section 3 or the unit text
   explains it); nothing broken (missing padding, clipped or overlapping
   elements, unreadable text or buttons, wrong placement); the same element
   looks the same as elsewhere (decision 10); desktop unchanged where required. It writes `visual-review.md` into the folder with PASS or
   FAIL and its findings.
5. **FAIL**: fix, take new screenshots, review again, at most three rounds; then
   stop and report.
6. **Gate in the runner**: without a PASS the unit reports
   `status: "failed"`, never `complete`, so its PR is not merged.
7. **Merge**: the orchestrator merges a unit's PR only after it read a
   `visual-review.md` with PASS for the PR's current head.

