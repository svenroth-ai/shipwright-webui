# Visual QA for the WebUI client

For any user-visible layout or interaction change, follow the shared root
instructions and read both campaign briefs before editing:

- [Mobile app](../.shipwright/planning/campaigns/2026-12-07-mobile-app-BRIEF.md)
- [Mobile app polish](../.shipwright/planning/campaigns/2026-12-10-mobile-app-polish-BRIEF.md)

Use the existing shared component or class for buttons, switches, selects,
panels, cards, forms, dialogs and sheets at every width. Preserve the desktop
arrangement unless the request specifically changes it. Use the approved
prototype or the nearest existing screen as the visual reference.

Before handoff or delivery, run the affected flows in an isolated browser with
synthetic data. Inspect fresh screenshots of the changed surfaces and relevant
states at each size:

| Viewport | Input |
| --- | --- |
| 390 × 844 | Touch |
| 820 × 1180 | Touch |
| 1180 × 820 | Touch |
| 1440 × 900 | Mouse |

Compare shared controls at 820 and 1440. Verify padding, readable labels and
contrast, no clipping, overlap or horizontal overflow, keyboard reach and
visible focus, and the final layout with reduced motion. On touch, verify
44 × 44 px hit targets, text of at least 12 px, input text of at least 16 px,
and the final scrollable content above the tab bar. Exercise applicable loading,
empty, success, error and confirmation states.

Record the tested revision, sizes, screenshots, result and any gaps. Keep
screenshots in the local review exchange, and follow the campaign workflow for
desktop baseline changes. Use the isolated stack and the documented F0 entry
point. Never use a production session or real data for visual QA.
