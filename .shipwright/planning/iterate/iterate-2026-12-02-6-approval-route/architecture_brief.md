# Architecture Brief: 6-approval-route

## The problem

Assistants propose outputs and other items; Leadwright keeps them as records in its state file. The operator
must be able to approve or decline an item (declining with a reason), confirm an output an assistant approved,
and switch on trust in another assistant's approvals, from the Command Center, including from a phone on the
Tailscale network over plain http. The Inbox must list every open item, not only legacy lead questions.

## What already exists here

- Leadwright's command line (the only writer of its state) with `item approve|decline`, `output confirm`
  and `state trust set|clear`, operator only (secret on stdin), with documented exit codes.
- In the WebUI: one client for that command line, a guard in front of every route that acts with the
  operator secret (checks the browser's origin markers, audits refusals), a validated reader of the state file,
  the assistant page and the Inbox page.

## What would newly, permanently exist

Four operator routes and one read route, a client list and a trust switch, a relaxed guard rule for plain http
(a trusted Origin is enough when the browser sends no same-origin marker). No new file, store or credential.

## Options on the table

- **A:** Routes call the command line as the operator; the Inbox reads open items from the state file; the guard accepts a trusted Origin when Sec-Fetch-Site is absent.
- **B:** Write the state file directly from the WebUI server.
- **C:** Keep the guard strict (secure context only) and require https for the phone.
- **D:** Do nothing: approvals stay in the terminal.

## Constraints that are not negotiable

Every WebUI write into Leadwright goes through its command line; the operator secret never reaches the browser
or a terminal; a request without a trusted Origin or a same-origin marker never runs the command line; every
Leadwright surface shows only when Leadwright's state file is present (broken is not absent).
