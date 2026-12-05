# Architecture Brief: a proposing watcher's approved answer

## The problem
Leadwright's background service lets an assistant that watches a Claude session propose an answer to the session's question. The operator approves the proposal (in the Inbox, or by saying Go in the session), and the service then asks the WebUI server to type that answer into the session's terminal. Today the server accepts such an answer only from a watcher that is allowed to act on its own, and it never checks that a human approved this exact text. A repeat of the request, or a crash between "decided to type" and "typed", must not type the answer twice. Separately, the Inbox's Approve button does not say what it will execute, and a decision whose Leadwright call timed out can be started a second time while the first child process still runs.

## What already exists here
- An answer route that types into a session only for an acting watcher, with per-session brakes, an audit file and a replay guard on the turn.
- An Inbox that lists items Leadwright holds for the operator and sends `item approve|decline` through Leadwright's command line, with a per-item in-flight key.
- Leadwright now records, per answer item, the answer's length and sha256, who decided it, and the operator's consent words.

## What would newly, permanently exist
A durable file of used answer item ids with a write-ahead state, an item check in the answer route, a new answer contract version, a revision sent with every Inbox decision, a read of Leadwright's kept full answer text, and button labels per kind.

## Options on the table
- **A:** Check the approved item in the answer route and keep a durable once-only file in the WebUI data folder.
- **B:** Let Leadwright alone guarantee once-only (it marks the item executing before posting) and make the route trust the item state.
- **C:** Have the route ask Leadwright's command line to mark the item used, as a transaction with the typing.
- **D:** Do nothing; keep acting watchers only.

## Constraints that are not negotiable
Nothing may be typed twice. A crash between storing and typing must never be read as "not typed". Tests never start the daemon or write to real user folders. Leadwright's state file may not be written by the WebUI.
