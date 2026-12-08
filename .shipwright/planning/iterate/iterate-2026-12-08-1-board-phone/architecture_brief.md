# Architecture Brief: Task Board on phone and tablet

## The problem
On a phone the three-column board has to be scrolled sideways, its filters and forms are built for a wide
screen, a mistaken column move has to be repaired by hand, and the campaign and pipeline lanes take much of
the screen. The owner reported this after testing on real devices.

## What already exists here
- A shared phone shell: width classes, bottom sheet, segmented control, undo toast, tab bar.
- A column move route and optimistic update in the client; browser-local preferences for view, density and
  card collapse.

## What would newly, permanently exist
Client code only: a phone arrangement of the board, a reusable sideways swipe gesture, a one-line lane strip,
an undo offer after a column move, and one browser-local preference (lanes collapsed or hidden). No server
route, no new field, no scheduled job, no credential.

## Options on the table
- **A:** A separate phone arrangement of the board with one column at a time and sheets.
- **B:** Keep the side-scrolling columns and only restyle them with CSS scroll snapping.
- **C:** Do nothing beyond the existing touch sizes.

## Constraints that are not negotiable
No server or API change. The desktop arrangement stays as it is. A swipe never runs an action. The
prototype signed off by the owner is the reference for the phone.
