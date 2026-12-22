# Mini-Plan: chat-stays-reachable

Spec: `.shipwright/planning/iterate/2026-12-22-chat-stays-reachable.md` (criteria in `ac.json` beside this file).

## Slices, in build order (tests first in each)

1. **Idle limit and version verdict.** `DEFAULT_CHAT_IDLE_TIMEOUT_MS` is 24 hours. `CHAT_VERIFIED_CLI` is 2.1.355; `judgeCliVersion` gains a verdict `newer` (greater than verified) beside `unverified` (differs otherwise); the start adds an info notice for `newer`, the warning for `unverified`.
2. **Lifecycle log.** One structured log line at process start (cause: message, remote, restart) and one at end (existing end reason, exit code or signal). A test proves that an address and message text never reach the line.
3. **Record of running chats.** New file `server/src/chat/chat-live-record.ts`: a small JSON file in the Command Center data folder, written atomically under the lock rules, with `add`, `setWish`, `remove`, `readAll`; unreadable or foreign shape reads as empty. The manager calls it at process start, wish change and every end path except server shutdown. Round-trip test with a fresh reader.
4. **Reconnect at start.** New file `server/src/chat/chat-restart-reconnect.ts`: after the chat engine is wired, read the record, drop entries with the wish off, start the rest through `startForRemote` with at most two at once; a refusal drops the entry and logs the reason. The chat's own choice is restored into the remote store before the start. Status after the start is idle, the activity clock starts then.
5. **Browser test.** On the stand-in CLI with a restartable isolated stack: chat with Remote Control on and a running process, restart, connected again without a message; one with it off stays at rest.
6. **Docs.** Regression guard notes for rule 1 and DO-NOT #5, architecture update, Settings help text.

## Alternative considered

Start every chat that has Remote Control wanted at server start (rejected in unit 3a and again here: unbounded number of processes for tasks nobody uses). Keep the Claude processes alive across a restart in a separate host process (rejected for this unit: a large change to process ownership; the reconnect loses only an in-flight turn, which a restart loses today as well).

## Risks

- A session resumed by the user in his own terminal during the restart is not visible to the gates; accepted as for "Connect now".
- The record is a new multi-writer file; it must follow the lock rule and never block a chat start when the write fails (log and continue).
- Three server chat files are at the 300-line limit; new code lives in new files.
