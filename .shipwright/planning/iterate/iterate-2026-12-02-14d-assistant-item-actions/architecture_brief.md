# Architecture Brief: Approve, Decline, Discuss on assistant items (WU 14D)

## The problem

The operator sees what Leadwright's assistants wait on (proposed outputs, an assistant's approval to
confirm, held messages, proposed task cards) in the Inbox and on the assistant page, but cannot act
on it there: each decision means leaving the WebUI for a command line. Decisions are frequent (every
output an assistant proposes) and must never type anything into a running session. A second, related
gap: design-review pages written by an agent run on the WebUI's own origin and could send the same
operator decisions themselves.

## What already exists here

- The operator routes `POST /api/org/items/:id/approve|decline` (WU 6), calling the Leadwright CLI
  with the operator secret on the server, behind an origin guard and an audit log.
- A read-only list of open items in the Inbox and a placeholder on the assistant page.
- The Inbox's "Answer in the terminal" navigation (never writes) and a source-scan fence test.
- Reminder rows in the Inbox with always-visible action buttons.
- The design-review viewer served by the WebUI server into a sandboxed iframe that keeps the same origin.

## What would newly, permanently exist

One shared client component with the three actions, used in three places, and the item list rendered
as action rows. On the server, no new route or store: stricter reply checks and a body limit on the
existing approval routes, and a sandbox CSP header on the existing design-asset route. The component
and its fence test are kept correct by whoever changes Leadwright's item kinds.

## Options on the table

- **A:** one shared action component in all three places, calling the existing routes; design assets
  served into an opaque origin by a CSP sandbox header.
- **B:** a link from each item to the assistant page, where a single action panel lives; design assets
  unchanged.
- **C:** serve design assets from a separate origin (second port) instead of a CSP sandbox.
- **D:** do nothing; decisions stay on the command line.

## Constraints that are not negotiable

- The approved mockups (01-inbox, 07-assistant): the same three actions, always visible, also on a phone.
- The Inbox never writes into a session; only the operator types into a terminal.
- Every WebUI write into Leadwright goes through the Leadwright CLI with the operator secret held server-side.
