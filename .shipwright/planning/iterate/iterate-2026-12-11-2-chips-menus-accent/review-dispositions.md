# Unit 2 review dispositions

Candidate: `4f1ea4a675675b2ab42d5f25aaa232e1f7e2beb1`. Review material is the merge-base client diff plus the scoped requirement excerpt. The original reports stay local.

## External code review

Both legs returned `revise`. The reported failures were traced to the source and executed browser tests; all dispositions below apply to the exact reviewed candidate.

| Finding | Disposition and evidence |
|---|---|
| Custom Snooze date field is not mounted up front | Intentional staged choice. All direct consumers were checked: `triage-deferred-envelope.spec.ts:183`, `triage-redesign.spec.ts:197` and `TriageQuickEdit.test.tsx:116` select **Pick a date** first. The native sheet uses a separate component and its own tests. R9 verifies keyboard focus and persists the picked date. |
| Duplicate phase and task state in the task header (two findings) | Not reproduced. `MissionTopRow.tsx:177` and `:226` are opposite arms of one ternary, so they cannot both mount. At 390 the compact title shows the session dot only. At 820 the title shows the task and phase chips once, while the tools and description stay in Info, as before. At 1180 the tablet instruments are below the title; at 1440 they are next to the actions. `PhoneInfoHead.tsx:51–60` preserves the Info instruments and description; `125-polish-chips-menus.spec.ts:188–195` uses strict single-element locators for the non-phone header. |
| Upright tablet loses Grade, Tests, Serves and description | No placement regression. The base already hid the header instruments under `!phoneLayout`; 820 × 1180 uses the phone layout (`useTaskDetailLayout.ts:96–103`). FR-01.38 (AN) explicitly puts those controls in Info for the four-tab layout. |
| Missing 44 × 44 phone Edit proof | The requirement refers to Task Detail, not the different Board card action. `117-task-detail-app.spec.ts:153–170` proves a full upward entrance, waits for its resting position, retains the existing width-and-height assertion, and taps the action to verify the destination receives focus. The pre-repair measurement sampled an in-flight element; the settled 48 px rows do not need a competing animation rule. |
| Phase table width may push the actions out | Measured in Chromium at 820 and 1440. `116b-board-touch-sizes.spec.ts:133–154` seeds a long saved label, checks the action cell stays inside the list and checks genuine pointer actionability for Launch and the menu. Both tests pass on this commit with the `max-w-36` cell constraint and truncated shared chip. |
| Details icon no longer flips | Intentional parity: the information icon is shared with the phone action; the accessible and visible `Show session details` / `Hide session details` text still reflects state (`headerMenuModel.ts:70,85`). The original action and keep-open behavior are preserved. |
| Mouse switch may render touch size before mounting | The controls render in the app and the shared shell sets `data-input` in a layout effect. The touch-sized fallback avoids smaller targets when no input mode is established. No viewport or pointer-query fallback is added to the product. The measured input, geometry and fit cases passed on all four sizes. |
| Missing or custom phase label handling (two findings) | Intentionally keeps the persisted identity. A known ID gets its canonical label; an unknown ID uses the saved identifier rather than guessing a label or substituting a different phase from the title. An orphan label alone has no reliable ID; the existing Iterate exception keeps the deliberate Iterate action default. |
| Switch focus probe first presses Tab before focusing a switch | The first Tab selects keyboard modality, not reachability. The existing placement suite independently follows the real Tab order and activates the switch (`124-desktop-controls.spec.ts:87–121` and `desktop-control-settings.ts`). |
| Store fixture write could race | `isolated-store.ts:193–204` is synchronous and calls `writeFileSync` at line 174. The refresh request runs after it returns. |
| Grade text loses a teal accent | The removed color was the generic teal callout highlight, not the A/B/C grade palette. The requirement preserves semantic grade colors on the grade surfaces, not the teal emphasis on the task instrument (`Instruments.tsx:58–63,93–101`). |
| Shared state-chip CSS could recolor other users | The only `.sw-chip` consumers are the shared Draft and named task state badges and the Settings task-state card. Ship's Log uses `.lb-chip` and is not a consumer. See `state-chips.css:1–9`. |
| `Flag` may not be imported | The import already includes `Flag` (`TaskCardStateSubmenu.tsx:13`); browser menus are exercised and TypeScript passed. |
| A 2 px outline could be invisible | Confirmed: the compiled utility inherited `outline-style: none` even though the width was 2 px. The focused browser assertion reproduced that exact computed style on Rename. The correction sets `focus-visible:outline-solid` and checks the entire computed outline on both Rename and Delete after keyboard navigation. |
| Settled transform check could fail with a different future fill mode | The shipped `sw-sheet-up` has no retained transform. The test checks the start below the viewport and the current settled state before unchanged size and tap assertions; it exposes an unintended future layout or animation change. |
| Draft and live-session chips use different metrics | Intended distinction, not a surface discrepancy: Draft uses the grey task chip treatment across views; active and awaiting states keep their existing readable status styles. Both Draft and non-Draft parity are exercised by `125-polish-chips-menus.spec.ts`. |

## Focused follow-up and test identities

Both external legs approved `49e0d958e8604294155319d975d7a5324f3c4573` after the solid keyboard outline fix. There were three low observations: two concern the same exact computed-outline assertion, and one concerns the Tailwind version. The assertion deliberately tests the accent as well as width and style on the configured Chromium project in its light theme; the installed project explicitly requires Tailwind 4 (`client/package.json:87`). Neither is a current defect. If the case is moved to another browser or theme, resolve the accent there and assert the three computed properties separately.

`2d637d4508ec02a85d6c7b9966cea5b3b5dd4876` preserves previous test identities and valid requirement links without changing client runtime code or removing behavioral assertions. The WSL suite certified that exact revision. The pre-event binding check reported no lost links; the out-of-scope binding check still requires this run's completion event.

## Browser repeat and unchanged-main control

The exact candidate's first 163-case scope reported 158 passed, 4 skipped and 1 failed, with no runner errors. The failure was `client/e2e/flows/118-inbox-devices.spec.ts:150`: at 1180 px with a mouse, the panel top was 137 px away from the list top, against a tolerance of 1 px. The identical candidate scope then reported 159 passed, 4 skipped and no failures. The specific failing case ran three times on unchanged `49a5fb8f444ef453601e745e23f960b25c26f43d`: two passed and one failed at the same width, assertion and 137 px offset. The test and product code were not changed between attempts. This is a separate pre-existing intermittent result from the earlier touch case at line 229; the repeat, not the initial attempt, provides passing execution evidence.

After adding the launch notice case, the first 165-case run on `3f2c3510` was green (161 passed, 4 skipped). The evidence refresh had 160 passed, 4 skipped and one failure, reproducing the separately diagnosed touch Inbox failure at line 229 with a 289 px offset at 1180. That refresh was not green. The single unchanged retry also had 160 passed, 4 skipped and one failure: the mouse case at line 150, 1180 px and the same 137 px offset reproduced on unchanged main in the earlier control. Neither refresh certifies a passing browser result. Both original reports are retained locally; no assertion was changed and the retry was not repeated.

## Launch notice layout follow-up

The second visual review exposed the launch reason extending 14.64 px past the panel at 820 px. On `2d637d45` the new Chromium geometry check failed at 820 and passed at 1440. `3f2c35104f9f4f543e7ff431db789fe03816b269` lets the heading wrap without clipping or hiding the reason; both geometry cases then passed. The two capture-only retries had fixture failures at different widths, so the recheck uses the successful width in each run; the full scoped regression and visual verdict are separate.

The exact wrapping delta passed scoped internal specification and code review; no wording, alert semantics or recovery action changed. The first external attempt lacked its dependency for one leg, and the other leg questioned whether the fixture could fail. The rerun used the already cached dependency and the actual before/after measurements; both approved. The remaining low note proposes asserting non-overlap as additional future-test coverage; ordinary wrapping already prevents overlap in the current layout.

## Board toolbar is a pre-existing Unit 4 issue

The same isolated five-second probe at 820 × 1180 touch reproduced the clipped toolbar on unchanged `49a5fb8f` and on `3f2c3510`. In the clipped layout the header height is 92 px and New task and Search end at 927.61 px and 1027.61 px, beyond the 820 px viewport. The candidate also switches to an in-bounds 134 px layout, with the controls ending at 688 px and 788 px. On main the short layout was sampled for all 302 frames; on the candidate 98 frames were clipped and 99 were in bounds. Separate readiness trials failed on both. Neither a successful screenshot nor the launch notice correction fixes the pre-existing toolbar. The serial campaign already assigns that toolbar to Unit 4.

## Internal code and doubt rounds

The earlier code findings were addressed by focusing the Snooze date field, bounding the phase chip, preserving persisted phase identity, keeping actual Launch green, and scoping the unfilled Guided icon to Ship's Log. The later doubt findings are resolved at this commit: testable keyboard focus in the task dropdown, measured long phase labels in the tablet and desktop table, and the unchanged full slide with the 44 px check taken at rest.
