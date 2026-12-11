# Shared controls review disposition

The original focus failure was transient: reduced motion left `transition-property: all` and a nonzero duration, so the first computed ring still had the old colour. A Chromium style probe identified the winning selectors. Focus is immediate in those existing rules, without changing the app-wide motion floor. The Markdown editor footer already had matching action heights, so no product change was made there.

The Stage 1 corrections restore the 44 px tap area, show full variable-length selections, and drive the affected controls with Tab and keyboard activation. The internal code and doubt findings were addressed with visible control boundaries, a contrast-safe focus colour (including system colours), disabled wrapped text, and preservation of the original reminder-mail option and help wording. The phone focus test failed before the system-colour fix and passed afterwards.

## External findings

| Source | Disposition |
| --- | --- |
| GLM 1, Opus 4 | Keep radio semantics for the single Board/List choice. No remaining role-based consumer of the retired tabs was found. The phone places the choice in its filter sheet, not the title bar. The test now requires the surface's exact group name; the existing phone, tablet and toolbar flows pass. |
| GLM 2 | Keep sizing on the Assistant fields shared by the wizard and assistant edit; narrowing to the wizard would exclude the phone dialog. |
| GLM 3, Opus 6 | Keep exclusive fixture creation. Playwright is serial and each isolated run has a dedicated temporary home, so there is no shared-writer race. Do not overwrite or pre-delete an existing fixture. |
| GLM 4 | Keep deliberate activation for the immediate-persistence settings choice: arrows move focus, Enter, Space or click saves. Confirmed by the reviewed plan and the persisted runtime flow. |
| GLM 5 | Reject invalid or non-opaque colour input instead of measuring a cached or composited pixel. |
| GLM 6 | Stop bounded Tab traversal if its target disappears; Tab itself does not activate the focused action. |
| GLM 7 | Keep the generic short approver option when the wizard has no supplied name. Only a nonempty variable-length name needs wrapping. |
| GLM 8, Opus 8 | Keep the mail-format width stable and preserve the original option labels. Browser tests change the choices and compare the widths. |
| Opus 1 | Make the existing close control selector win over the broad dialog focus rule. |
| Opus 2 | Assert the measured 44 × 44 px floor instead of only logging it. |
| Opus 3 | Restore the previous pointer assertion for plain-session runtime; separately prove keyboard selection and persisted task state. |
| Opus 5 | Restore the terminal appearance preference in the same browser and verify it after reload. The Codex setting already restores its initial value; the remaining form values are drafts until Save. |
| Opus 7 | Restore normal system-colour emulation in a `finally` block. |

## Independent visual review

The first visual review failed on a missing border around the Assistant's native selects and incomplete screenshots of Settings, Task state and the configured Fix-now defaults. Chromium reproduced the missing border (0px where the shared field needs 1px). The correction keeps the shared Assistant field rule as the owner and verifies border, fill, radius, 44px touch targets, preserved options and keyboard focus. The capture code now selects each named Settings card and verifies that a photographed field is inside the viewport and not covered by an overlay. Fix-now uses an injected synthetic project tier response to exercise the selected labels the operator sees when a project has defaults. The independent follow-up passed for `02e2b5553335fdc3d13b4874a67d755ba5aeecaf`: it observed the requested controls in the corrected captures, full values and visible field borders. The local evidence is the unit's `visual-review.md` and the two sets of isolated screenshots.

## Delivery verification

The four accepted criteria were reworded as Given/when/then outcomes without changing their meaning. The first frozen record remains intact, and its second record documents the wording revision. The original Chromium run passed 188 cases. The evidence reader folds repeated viewport cases by file and test title, which reduces this run to 163 distinct identifiers. The expanded regression run includes the original selection plus related Settings, Assistant and Edit Task flows. It passed 239 cases with six skips and no failures or flaky results, supplying additional executed cases without changing the original assertions or the immutable results record.

## Visual baseline exception

Unit 1 explicitly prescribes the neutral grey/white Board/List control instead of the prototype Board header's dark variant. The operator approved `palette-open.png` in addition to the unit's listed images. Linux run 48669895463 generated it from `757a3be4313c02cc91e2d970e8395bb1500df486`. All 7,625 changed pixels are within the Board toolbar behind the overlay (x 501–867, y 56–95). No pixel in the palette changed. Linux run 48675087933 on `02e2b5553335fdc3d13b4874a67d755ba5aeecaf` returned an empty changed-baseline list; all six reviewed images match the regenerated output byte for byte.
