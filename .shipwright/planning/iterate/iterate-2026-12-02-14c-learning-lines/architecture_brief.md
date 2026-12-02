# Architecture Brief: edit and remove learnings lines from the assistant page

## The problem

The assistant page shows what an assistant learned but cannot change a line: a wrong or outdated line stays in the
assistant's memory until someone edits a file by hand. Leadwright now owns that file and offers commands to edit and
remove a line safely; the Command Center must use them, and must stop having any way of writing assistant files itself.

## What already exists here

- A fold route that runs a Leadwright command with the operator's secret behind a guard that trusts only same-origin browser requests.
- A list route that shows the lines (without the fingerprint each line needs for a safe change).
- A secret-gated "write one organisation file" route for the shared documents, still reachable by an external caller.

## What would newly, permanently exist

Two more operator routes beside the fold route (edit, remove) and the edit/remove buttons on each line. Nothing is
stored by the Command Center; Leadwright keeps the audit.

## Options on the table

- **A:** Two new operator routes that pass the line number, its fingerprint and the new words to Leadwright's commands.
- **B:** One route that accepts a whole new list of lines and sends it to Leadwright.
- **C:** Keep writing the learnings file from the Command Center through the existing file route.
- **D:** Do nothing; edit the file by hand.

## Constraints that are not negotiable

Leadwright is the only writer of its files; the operator secret never reaches the browser; a change to a line that
moved or changed must be refused, not applied to another line.
