# Assistants start work sessions in projects (FR-01.82)

Producer consumed: Leadwright 51c880e (PR 207), read from its code and its work-start contract. The vendored state schema and CLI contract are byte copies of that commit. The route's own wire contract is `server/src/contracts/assistant-work.contract.json`.

## Decision
One daemon-only route, `POST /api/external/assistant-work`, starts `claude.exe` with an argv array in a new task's terminal. This is a second narrow exception to "the Command Center never spawns Claude" (rules 1 and 17) and covers exactly this route.

The session is deliberately an ordinary one: the operator's user and project settings, plugins and hooks, no tool restriction, and it merges its own pull request as Shipwright does (operator's decision). The one pinned flag is `--permission-mode auto`, so a start is never a permission bypass.

## What bounds it
The command was written by a model. It is not trusted; it is compared. The route needs: the daemon token; the stored request with the same text and digest; an acting assistant, or the operator's approval of that digest; a project the operator listed, that is registered, trusted, its own real path, and not writable by the assistant; the fixed template of its kind on one visible line without `@` file references or options; once per key; and limits.

## Residual risk
- An acting assistant's iterate text starts a session that nobody read first. A prompt injection into that assistant reaches a session with the operator's rights, held only by auto mode, the template and the limits.
- The approval lives in `leadwright.json`. Whoever can write that file can approve. A start is refused when any assistant has a write folder overlapping the leads folder.
- The session inherits the server's environment like an embedded terminal does, minus `LEADWRIGHT_*`, `SHIPWRIGHT_*` credentials and the Codextender token. The operator's own variables stay.
- A session that stops to ask a question waits silently; reporting it belongs to Leadwright's daemon. Its cost is not counted against the assistant's budget.
- A process that exits at once has still been answered as started.
- The text of a work proposal is written by Leadwright, and its current header says that approving starts nothing. That is true today (Leadwright ends such requests as failed and does not call this route). The Inbox therefore states the folder and what approval allows in this server's own words. Leadwright must change its header before it calls the route, and must not send items approved under the old one.
- The pull request rule applies to triage cards (`fix`). An acting assistant's free `iterate` text can name a pull request; that is the first risk above. The quoted card text of a `fix` is not compared with the card.
- A proposal without that restriction may also be approved in the assistant's own session (Leadwright checks that its CLI printed the item before the operator's turn).
- `start_failed` covers passing faults (lock busy, state file being replaced, spawn error) as well as "never again". Sending the same body again is always safe, so the caller may retry a bounded number of times.
- The option filter on the free text matches Leadwright's rule and is a heuristic, not a boundary.
- After a WebUI restart a slot stays taken if the old server's process id has been reused, for at most 48 hours.
- Deliberate: a recorded key whose card is gone (crash, or the card was deleted) is refused for good; never twice
  matters more than once for sure. A repeat of a started request tries the triage promotion again, and the triage tool
  refuses it when the card is already taken up. The state file is read without a race-free link check on Windows;
  whoever can swap that file can also edit it, and no assistant may write its folder.
- A failed triage promotion is retried only when the same request is sent again. The task link keeps the card from being taken up twice meanwhile.

## Alternatives rejected
- Typing the command into the task's shell from a browser: needs an open page and passes model text through a shell.
- The restricted launch profile of assistant tasks for unattended work: contradicts the operator's decision; the work could not be done.
- No ledger, the task card as the only record: a deleted card would allow a second start, and the daily limit would reset.

## Judgement calls
- Every pull request card is a proposal: no author is stored, so no card can be shown to be the operator's or Dependabot's. A pull request or unknown GitHub card needs approval in the Inbox; approval inside a session is not enough.
- Triage ids longer than 8 hex digits are refused: the task link field accepts only that form, and without the link a card could be taken up twice.
- Write folders: stricter than Leadwright's contract. Besides the requesting assistant's own, no assistant may be able to write the whole project or its `.claude` folder, or the leads folder. Another assistant's subfolder (docs) does not block a start.
- One session per request: a new approval item for an already started request is a conflict.
- Approval, stage, project and triage card are read again right before the process starts.
- Done means the close action. Dragging a card into the Done column only moves it and leaves the session running.
- A key whose card was deleted is a conflict, and one whose start never finished is never started again; a new request is needed.
- The error names are Leadwright's; a malformed or oversized body answers `digest_mismatch`.
