# Architecture Brief: messages between assistants in the Command Center (WU 7)

## The problem

Assistants now write to each other (Leadwright stores the message and wakes the recipient). The operator
cannot see those conversations in the Command Center, cannot read a message that Leadwright holds for
approval (a sender that only proposes, or a fourth message in a pair and topic), and so would approve it
blind. Alongside, a review found the operator routes could be reached by a sandboxed page in one network
setting, and that a second tab could start a second decision for the same item while a first still runs.

## What already exists here

- A read-only state-file reader that deliberately never keeps message bodies in memory.
- A CLI client for Leadwright with a read limiter and a cross-site guard for GETs that start a process.
- An Inbox list of open items (including held-message items, without text) with Approve, Decline, Discuss.
- Operator routes that run the CLI with the secret on the server; a trusted-origin policy with several modes.

## What would newly, permanently exist

A GET route and a small client component listing an assistant's messages, one extra CLI read feeding the
item list when a message item is open, two new server fields on the item view, an in-flight guard in the
approval routes, and a rule in the origin policy. No new store, no new write path into Leadwright.

## Options on the table

- **A:** read messages through Leadwright's own `message list` (a CLI read), including the text of a held
  message for the item list.
- **B:** extend the state reader to keep message bodies and read the file directly.
- **C:** show only a link on the item ("open the assistant page") and no text in the Inbox.
- **D:** do nothing; messages stay invisible, held ones are approved from a command line.

## Constraints that are not negotiable

- The WebUI never sends or types anything into a session; Approve goes through Leadwright's CLI only.
- Leadwright features appear only when its state file exists; a broken file is not the same as an absent one.
- Every write into Leadwright goes through the CLI with the operator secret held on the server.
