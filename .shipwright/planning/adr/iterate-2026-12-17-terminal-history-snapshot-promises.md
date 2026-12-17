# Saved terminal screens obey history off, Clear and retention

Run: iterate-2026-12-17-terminal-history (campaign Bugfixing minor Fixes, unit W1). Requirement FR-01.28.

## Context

ADR-088 introduced the screen snapshot (`<taskId>.snapshot`) beside the output log and kept it on purpose: it was written whatever the history size, it survived Clear and no sweep removed it. Three promises of FR-01.28 were therefore broken: history off wrote a snapshot anyway, "Clear history" left the snapshot and the live screen so the old screen came back on the next attach or detach, and old snapshots lived forever. All three were verified on main 3e78e446b before the change.

## Decision

1. **Partial reversal of ADR-088.** The snapshot is no longer exempt from the history setting, from Clear or from retention. ADR-088 stays in force for the snapshot format, the live-mirror-first replay and the write on last detach and on exit (rules 20 and 21).
2. **History off** (scrollback max bytes 0): nothing is written to disk and the snapshot directory is not created. The live in-memory screen of a RUNNING terminal stays (judgement of the unit, veto path below). A snapshot already on disk from before the switch is not replayed; it is removed by retention.
3. **Clear** also deletes the snapshot and wipes the live mirror (erase cells and scrollback, keep modes and the active screen). A per-task clear fence is bumped before and after the wipe; a snapshot write that serialized the old screen is dropped, so Clear wins against a write in flight. Screens already open in a browser are not wiped; the effect is on the next attach.
4. **Retention:** the daily and boot sweep deletes a snapshot older than the retention period (default 1 day) when its task is not active and has no running terminal, also while history is off. Activity and age are re-checked inside the snapshot's per-task queue right before the delete.

## Irreversibility

Deleting an old snapshot cannot be undone: after the sweep the restore screen of a stopped terminal is gone for good, exactly as it already was for the output log. This is intended (retention promise), not a bug, and there is no soft delete.

## User-visible effect of retention

With the default retention of 1 day (`SHIPWRIGHT_TERMINAL_SCROLLBACK_TTL_DAYS`) a stopped task that is not active (done, draft, backlog) shows a blank terminal once its snapshot is older than a day, because the snapshot is the only replay source (CLAUDE.md rule 20). The snapshot reuses the log's retention value; a separate value is a possible follow-up, not built.

## Promises kept outside the frozen criterion

The frozen cleanup criterion (FR-01.28, retention) is worded as outcomes and may not carry env var names or logging rules, so two promises of the older wording are stated here and remain true in code: (1) the retention period is configurable through the environment variable SHIPWRIGHT_TERMINAL_SCROLLBACK_TTL_DAYS (default 1 day) and applies to saved output and saved screens alike; (2) structured logging of the cleanup never echoes terminal content or command bytes (the snapshot sweep logs only counts: deleted, remaining, errors). Operator decision open: whether to restate both inside the criterion text (needs a signed answer, since the frozen text changes).

## Rules touched

Finalize (exit snapshot) is now abortable by a user clear (it passes the clear fence). The snapshot sweep is a second, automatic, irreversible delete path next to `/clear-scrollback` (regression_guards.md entry 18 amended). The boot pass runs after PTY-host re-adoption, so an adopted running terminal counts as live.

## Known residue

Old `.log` files from before history was switched off are neither swept nor cleared while history is off: the scrollback store is a documented no-op in that mode. Not changed here. After an attach the client nudges the pty to repaint (CLAUDE.md rule 29), and a running program redraws what it shows: a Windows shell (ConPTY) repaints its visible lines, a full-screen program such as Claude repaints its whole visible conversation. That repaint flows into the live copy and is written to disk again at the next detach like any other output. Clear removes the stored and live history at the moment of the clear, not what the running program itself keeps showing (found by the real-browser check and the doubt review; disk consequence accepted). If deleting the snapshot fails after the live copy was already wiped (for example an antivirus lock on Windows) Clear answers 500 and the preservation gate may keep the old snapshot until the user retries Clear; the failure is loud, no silent partial. Re-entering the alternate screen in the mirror clear can leave the mirror cursor off until the program repaints (cosmetic). Retention age is the newer of the snapshot and the output log mtime, so a task that just stopped keeps its saved screen even when the exit write was skipped by the preservation gate. Residue: only the output log is consulted (not its rotated copy), and a stat error other than a missing file counts as no log; this matters only after a failed log rotation followed by no further output and an exit, in which case the snapshot ages by its own time as before. Possible follow-up: take the newest of the snapshot, the log and the rotated log. The PTY host keeps no screen copy; a re-adopted terminal replays from the output log, which Clear deletes.

## Decisions (veto path)

Listed under "Decisions" of the campaign units file: (a) history off keeps the live in-memory restore, writes nothing; (b) old snapshots are deleted by retention (irreversible); (c) pre-switch snapshots are hidden from replay while history is off. The operator can veto any of them.
