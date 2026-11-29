# Architecture Brief: board card shows whose session it is (purple assistant pill)

## The problem
On the Task Board the operator cannot tell at a glance which cards belong to an AI assistant and to which one:
today a card shows a nameless robot glyph when an assistant created it and a separate grey chip with a raw id
while one holds it, and once the hold is released a finished assistant task looks like the operator's own.

## What already exists here
- Task records already carry who created them (an origin tag), who holds them (claim fields) and who handed them
  back (a handoff record); the board reads all of them today.
- The board already loads the org chart (assistant ids to display names) through one cached query.
- A design-token file with a machine-checked WCAG contrast ladder.

## What would newly, permanently exist
A small shared "assistant pill" component (robot icon + name, light and dark tone) and six colour tokens with
two contrast-ladder rows. No new data, no new route, no new write. Later units reuse the pill in the Inbox.

## Options on the table
- **A:** One purple pill per card naming the assistant, replacing the glyph and the claim chip.
- **B:** Keep both existing signals and recolour them purple.
- **C:** Show the assistant only on the task detail page, not on the card.
- **D:** Do nothing.

## Constraints that are not negotiable
Read-only: no new task fields and no writes to Leadwright data. The UI word is "assistant". Approved mockup
03-board.
