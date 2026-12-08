# Mini-plan: Task Detail on phone and tablet (FR-01.38)

Run: iterate-2026-12-08-3-task-detail. Client only: no server route, API field or write surface.

## Approach
1. One layout decision (`useTaskDetailLayout`): phone = width class compact (< 600px); tablet = not phone and (touch or below 1024px); everything else is the unchanged desktop.
2. Phone: one tab row Mission | Terminal | Files | Info on the shared SegmentedControl. The Files & Terminal three-pane shell stays mounted at all times (hidden with CSS), so the terminal and its socket survive every switch. Mission and Info are two views of one MissionBody instance (state, feed, agents; then everything to look up).
3. Tablet: columns 220 | terminal | 280. Under 480px for the terminal the file tree becomes a "Files" tab of the right card; still under 480px the right card starts closed and a button in the terminal head opens it. Never persisted.
4. Header menu: one entry list rendered as dropdown or, on a phone, as the shared bottom sheet.
5. Terminal key bar: same ten keys, two rows on a phone (CSS grid).
6. Ship's Log entries link with `?pane=mission`; the Mission view is shown without saving it, so other entry points keep their default.

## Risks
- Terminal remount or a pty resize to a zero-sized box on a tab switch.
- Persisted desktop pane widths overwritten by tablet sizing.
- A removed control that has no new home.

## Proof
Unit tests for the new modules; an E2E spec on the isolated stack at 390x844, 820x1180, 1180x820 and 1440x900; existing specs that asserted the replaced layout updated.
