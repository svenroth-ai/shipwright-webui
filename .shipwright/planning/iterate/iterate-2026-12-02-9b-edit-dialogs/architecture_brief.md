# Architecture Brief: assistant page edit dialogs (WU 9B)

## The problem

Once an assistant (a Leadwright lead) is created, the operator cannot change it from the Command
Center: its page shows every setting, but each Edit and the control hint's Fix are disabled
placeholders. To change the wake, approver, folders, budget, status, stage or skill, the operator
has to recreate the assistant or edit Leadwright's state by hand. A freshly created assistant also
has no place to run the skill check's model step.

## What already exists here

- Leadwright CLI transport with contract check and operator secret on stdin (`leadwright-cli-client.ts`).
- Leadwright CLI `state update --group <g> --if-match <rev>` (7 groups), `wake options <id>`, `skill check`, `skill check-task create [--control on]`.
- The new-assistant wizard (WU 9A): its steps' fields, its routes `GET skill-check`, `GET wake-options`, `POST skill-check-task`.
- Operator-route guard (Origin + shared audit file), org write guard, chart-membership check.
- The assistant page (WU 14B) reading `leadwright.json` through the state reader, query keys per assistant.

## What would newly, permanently exist

One HTTP write route per settings group (`POST /api/org/leads/:id/settings/:group`) that turns a
group's fields into one `state update` call. A process-memory list of the skills the skill check
reported in the last hour, which the write route consults before a skill change. Six client
dialogs built from the wizard's fields, kept in step with the wizard and the CLI's group list by
whoever changes either.

## Options on the table

- **A:** one write route per group, each a single `state update --group` with If-Match; the server builds the change from the group's fields plus the current record.
- **B:** one write route taking a whole settings object, split server-side into several group updates.
- **C:** the client sends Leadwright's raw `change` object, the server passes it through.
- **D:** no WebUI edit: open the wizard again for an existing assistant and replace the record.
- **E:** do nothing: the operator edits through the Leadwright CLI in a terminal.
- For the "skill change only after the check" rule: enforce it in the client only, or server-side as well (a ledger of checked skills), or by having the write route run the check itself.

## Constraints that are not negotiable

- Every WebUI -> Leadwright write goes through the Leadwright CLI transport with the operator secret held server-side.
- Leadwright's `state update` groups and If-Match semantics are Leadwright's interface (read-only from here).
- Presence gating: a WebUI user without Leadwright sees nothing new.
- AS-14 (brief): every setting has an Edit that opens the same wizard step; a skill change always runs through the skill check; 412 shows the new state.
