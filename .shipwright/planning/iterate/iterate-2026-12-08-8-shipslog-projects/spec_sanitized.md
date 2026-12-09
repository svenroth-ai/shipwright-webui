# Sub-Iterate 8: Ship's Log and Projects (complexity medium)

Requirement FR-01.38 (app-like phone and tablet layout of a React web app). Client only: no server route or API field may be added.

Ship's Log (a project's home page): the grade card is collapsed by default, "Why an A?" expands the details in place; the logbook is one grid with fixed columns (date, kind, title, requirement, gates, commit), two lines per row where narrow; right column 392 px at 1440; a search icon in the title bar. Projects page: general improvements and a phone layout; project settings and Remove use the app's bottom sheet on a phone. The logbook's navigation does not change. The signed-off prototype is the visual reference.

Hard rules: touch targets at least 44 px; typed input survives rotating the phone; no double send; the desktop does not change beyond what is asked; files under 300 lines.

Acceptance criteria:
- Logbook cells of every row share the same left edge per column at 1440, 820 and 390.
- The grade details are hidden until "Why an A?" is used.
- Every project action of the desktop page is reachable at 390 touch.
- A visual review against the prototype passes before merge.
