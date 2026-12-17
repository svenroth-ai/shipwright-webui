# Architecture Brief: terminal-history

## The problem
The terminal keeps a screen snapshot on disk so a closed terminal can show its last screen again. Three promises are broken: with history switched off a snapshot is still written; "Clear history" leaves the snapshot and the live screen so the old screen comes back; and snapshots are never deleted after the retention period (only the output logs are).

## What would newly, permanently exist
One small cleanup step in the existing daily/boot sweep that also deletes old snapshot files, one new clear path that also resets the in-memory screen copy, and a rule that nothing is written while history is off. No new service, file, setting or place data is written.

## Options on the table
- **A:** Teach the existing writers, clear route and sweep about snapshots (guard writes, add a clear fence, add a snapshot sweep).
- **B:** Do not keep the in-memory screen copy at all while history is off.
- **C:** Do nothing and reword the requirement to say snapshots are kept.

## Constraints that are not negotiable
Clear must never leave a copy of the old screen reachable; deleting an old snapshot is irreversible.
