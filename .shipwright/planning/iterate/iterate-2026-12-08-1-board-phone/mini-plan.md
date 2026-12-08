# Mini-plan: Task Board on phone and tablet (campaign mobile-app, unit 1)

Client only. No server route, no API field.

1. One switch for "phone or tablet": width below the desktop class, or touch. The mouse desktop keeps
   today's markup.
2. Shared pieces in `components/common/`: a swipe gesture (touch and pen only, axis lock, never runs an
   action on release), a one-line lane strip, a form dialog that is a full-height sheet on the phone.
3. Phone board: shared segmented control for the columns, one column pane with swipe, no drag and drop,
   a filter button opening a sheet with view, density, all filters and lane hiding.
4. Lanes: collapsed and hidden state in one browser-local store read by lanes and filters.
5. Undo: only after a pure column move succeeded. A per-card move counter, bumped by every path that
   changes a card's column, withdraws the older toast and blocks its Undo; Undo re-reads the card first
   and acts only if it is still where the move put it. The optimistic rollback is narrowed to the one
   failed card, so it cannot overwrite a newer move.
6. Bottom edge: board, list and empty state end 8 px above the tab bar or screen edge on phone and tablet.
   The safe-area inset stays owned by one element: the tab bar on a phone, the shell on a tablet.
7. Tests: unit tests for gesture, undo, store and lanes; one browser spec at 390 touch, 820 touch and
   1440 mouse against the real server.

Alternatives not taken: a carousel with CSS scroll snapping for the phone columns (fights the card's own
menus and sheets, and gives later units no gesture to reuse); server-side undo or a stored previous column
(needs an API field, which this campaign excludes).
