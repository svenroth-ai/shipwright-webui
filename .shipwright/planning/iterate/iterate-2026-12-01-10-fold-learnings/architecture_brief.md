# Architecture Brief: 10-fold-learnings

## The problem

An assistant collects one-line learnings in a text file. The operator decided that these lines are folded
into the assistant's skill only on the operator's own click, and that the Inbox reminds the operator once
an assistant has five or more lines not folded yet. Today the WebUI shows the file read-only, the Fold
button is disabled, and the Inbox says nothing.

## What already exists here

- Leadwright's command line (the only writer of its state): `learning list` (each line with a folded flag,
  a hash of the unfolded lines, and whether to remind) and `learning fold --if-match <that hash>`, operator only.
  While five or more lines are unfolded, Leadwright itself keeps one open reminder record in its state file.
- In the WebUI: one client for that command line (operator secret passed on stdin), a guard in front of
  every route that acts with the operator secret, a validated reader of Leadwright's state file, the
  assistant page with a disabled Fold button, and the Inbox page (project-grouped rows and banners).

## What would newly, permanently exist

Three WebUI routes (list the lines through the command line; fold through it as the operator; read the open
reminder records from the state file), the state-file reader also validating the reminder records, and an
Inbox banner per reminder. No new file, store, job or credential; Leadwright stays the only writer and keeps
the five-line threshold.

## Options on the table

- **A:** Page lists through the command line and folds with the hash it showed; Inbox reads Leadwright's open reminder records.
- **B:** Inbox runs the command line's list for every assistant on each Inbox refresh and decides the reminder itself.
- **C:** Fold only on the page; no Inbox reminder until the general Inbox item list (a later unit) exists.
- **D:** Do nothing: keep the button disabled.

## Constraints that are not negotiable

Every WebUI write into Leadwright goes through its command line; the operator secret never reaches the browser
or a terminal; every Leadwright surface shows only when Leadwright's state file is present (broken is not absent).
