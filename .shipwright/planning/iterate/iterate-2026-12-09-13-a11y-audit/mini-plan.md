# Mini-plan: accessibility audit (FR-01.38, mobile-app unit 13)

## Approach
Client only. No server route, no API field. No axe rule is disabled; the only exclusion is the xterm DOM (`.xterm`), with the reason written in `e2e/helpers/a11y-audit.ts`.

1. Dev dependency `@axe-core/playwright` (client). Helper `e2e/helpers/a11y-audit.ts`: one axe run per screen (serious and critical fail), a keyboard walk (Tab, then Shift+Tab from the end of the page, because xterm sends Tab to the shell and is a one-way door): every stop shows a focus ring and is inside the viewport, every visible control is a stop.
2. Spec `e2e/flows/123-a11y-audit.spec.ts` on the isolated stack: board, create dialog, filter sheet, task Mission and Terminal, inbox, triage, projects, Ship's Log, org (+ assistant, Last night, new assistant), settings, diagnostics, more, install steps (Settings card and the iPhone sheet) at 390, 820 (touch) and 1440 (mouse), plus touch size checks (text 12, fields 16, targets 44) on the touch sizes.
3. Fix what the first runs found: nested interactive roles (task card, project card, the dnd draggable wrapper), names that do not contain the visible text (More/Settings rows, task title, terminal Esc key), unnamed selects, contrast (Board/List tab on the dark bar, Ship's Log phone label, new-task strip and override link, Mission counters on the accent tint), headings (h1 on Board and Task Detail, h2 for the Mission side panel), a duplicate landmark, the no-CLI banner link to 44px on touch (and drop the text-based skip in spec 119).
4. Findings not fixed are recorded in the unit result and follow-ups.

## Tests
Spec 123 (axe, keyboard, touch sizes). Unit tests that pinned the old accessible names or the old role updated (More, Settings, Install, TaskBoardColumns, ProjectContextStrip); spec 117 settings/more and 119 org adjusted for the new names / the banner.

## Alternative considered
Disabling or relaxing rules to get green: refused by the brief. A real drag handle button per card (the proper fix for the draggable wrapper) would add a visible control on desktop; the wrapper keeps its keyboard drag and becomes role group instead.

## Risks
The accessible names of the More and Settings rows are now longer (label plus second line). Tests keyed on the exact name were updated. Desktop visuals: the active Board/List tab gets a lighter teal, the new-task strip text and the Mission counter label darker greys; baselines for those regenerate through the workflow only.
