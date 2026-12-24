# Architecture Brief: bound the session log the task page keeps in the browser

## The problem
The task page downloads a session's whole log into the browser and keeps it as one string, again once a minute. For a long session (235 MB measured) that is one 245 MB response and a 747 MB heap; on a phone the browser ends the page every few seconds, on every tab. It gets worse as sessions grow.

## What already exists here
- A stateless transcript route that reads a byte range `[fromByte, EOF)` cut on line boundaries.
- A client poller that accumulates deltas and re-reads the whole file every 60th poll to heal divergence.
- A bounded reader that can read a range counted from the end of a file.
- Other routes that already read only a bounded tail of the same file (mission context 512 KiB, subagent transcript 1 MiB, the chat's own history 2 MiB with paging, session info with a scan cap).
- The Mission tab, which derives its activity feed in the browser from the accumulated text.

## What would newly, permanently exist
One optional query parameter on the transcript route (`tailBytes`) and one optional response field, plus a fixed limit constant in the client and a trimming rule for the accumulated text. The server keeps no state for it. Whoever changes the transcript protocol keeps the two mirrored type definitions and the limit in step.

## Options on the table
- **A:** An optional tail parameter on the existing route; the client asks for the newest 8 MiB as its baseline and trims what it accumulates.
- **B:** No server change: the client first asks past the end of the file to learn its size, then asks for a range near the end and drops the first partial line itself.
- **C:** The server derives the Mission activity feed and the browser receives cards, never raw log text.
- **D:** The client stops requesting log content while the Mission tab is not shown, and loads it whole when the tab is opened.
- **E:** Do nothing; long sessions stay unusable on a phone.

## Constraints that are not negotiable
- The transcript endpoint stays stateless and its reads are cut on line boundaries only (project rules 4 and 5).
- Claude's session log is read only.
- No shared code between the server and client packages; shared shapes are mirrored.
