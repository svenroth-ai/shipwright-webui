# Architecture Brief: Org page tree, archived assistants and restore (campaign assistant-sessions 14A)

## The problem

The operator cannot see who steers whom among their assistants, cannot tell a sleeping (inactive) assistant from a
working one, and has no way to bring back an archived assistant without editing Leadwright's files by hand, which
the campaign forbids. Separately, any website open in the operator's browser can make the Command Center start
Leadwright processes through two read routes of the assistant page, as often as it likes.

## What already exists here

- A read-only reader of Leadwright's state file (validated, cached) behind every Org page read.
- One client for Leadwright's command line (exit codes respected, operator secret on stdin only), and an
  operator-route guard in front of the one existing operator route (the assistant start route), with its audit file.
- A cross-site guard in front of every Org page write; reads are not guarded.
- The Org page with a flat chart and one card per assistant; the assistant page (read-only).
- Leadwright's own commands: `state restore --preview` (read) and `state restore` (operator only, If-Match).

## What would newly, permanently exist

Three new routes under `/api/org/archived` (a list read from the state file, a preview that runs Leadwright, and a
restore that acts with the operator secret), and an in-process limiter in front of every Org read that runs
Leadwright: a request is refused when the browser says it comes from another site or port, concurrent reads of the
same thing share one run, and too many runs at once are refused. The Org page team (this repo) keeps them correct;
Leadwright stays the only writer of its state.

## Options on the table

- **A:** separate archived routes plus a limiter and site check on the process-spawning reads.
- **B:** put archived assistants into the existing org-chart answer and restore through a generic Leadwright
  command passthrough route.
- **C:** no restore in the page: show the archived list read-only and tell the operator the Leadwright command.
- **D:** do nothing on the read routes beyond the site check (no sharing, no cap).

## Constraints that are not negotiable

- Leadwright is the only writer of its state file; the Command Center writes only through Leadwright's command line.
- Operator-only actions need the operator secret, which never reaches the browser or a terminal environment.
- On plain http over Tailscale browsers send no Fetch Metadata; a missing header must not block a read.
- Every Leadwright feature shows only when Leadwright's state file exists.
