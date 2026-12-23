# Architecture Brief: which chats the Command Center connects again after a restart

## The problem
After a restart, chats with Remote Control on are meant to be reachable from the phone again without a message. On 23 December
2026 the operator's chat did not come back: the record of chats to connect again was empty although the chat had been running
17 minutes earlier. The server log is truncated at each start, so the reason is lost. Today a chat is on that record only while
its Claude process runs; a process that ends by itself takes the chat off the record for good.

## What would newly, permanently exist
- A record entry can outlive its process ("resting entry") when Remote Control is wanted and the process ended by itself.
- A per-chat count of such ends in a row, and a limit (3) after which the chat is left out until the user writes.
- A list of the last 20 removals from the record with reason and time, in the same file, logged at the next start.
- One kept generation of the server log.

## Options
1. Keep the entry as a resting entry and let the existing reconnect at start connect it (same gates, same bounds).
2. Restart the process at once when it ends by itself, while the server runs.
3. Do not change which chats reconnect; only add the removal list and the kept log, and wait for the next case.
4. Reconnect every chat that has Remote Control on and an earlier conversation, whether or not it was on the record.

## Recommendation
Option 1, together with the removal list and the kept log.

## What is deliberately not built
- No restart of a process while the server keeps running.
- No change to the gates of a start without a message, the idle limit, or the process limit.

## Unknowns
- Which path removed the entry on 23 December 2026. The removal list and the kept log are there to answer that next time.
- Whether the disconnect seen later that day (process running, server state "connected") has a cause on this side at all.
