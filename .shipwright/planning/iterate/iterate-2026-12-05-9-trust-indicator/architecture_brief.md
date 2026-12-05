# Architecture Brief: a trust hint for a proposing assistant

## The problem
An assistant in stage "proposes" puts its proposals (a task to create, an answer to send, a message, an output) before the operator, who approves or declines each. The operator decides by hand when to let such an assistant act on its own. The assistant page gives no hint how often the operator has approved its proposals lately. The operator wants one line, read only, next to the stage: how many of the latest proposals in a row were approved. Nothing may switch the stage automatically.

## What already exists here
- The assistant page reads Leadwright's state file (items with kind, state, who decided, when opened) on every load and shows the stage switch.
- The Inbox and the page invalidate the page read after every decision.

## What would newly, permanently exist
One pure counting function on the server, one new field in the page view (mirrored on the client), one small display component, and a refreshed copy of Leadwright's state schema (the old copy rejects the newer item states done and failed).

## Options on the table
- **A:** Count in the page-view projection from the items already read; show a status line next to the stage.
- **B:** Have Leadwright keep a counter in its state and expose it.
- **C:** Compute in the browser from the Inbox item list.
- **D:** Do nothing; the operator judges from the Inbox history.

## Constraints that are not negotiable
Read only: no new Leadwright command, no write to Leadwright's state, no automatic stage change, no new button. Only the operator's own decisions count.
