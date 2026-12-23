# Iterate: a chat stays reachable (FR-01.86)

Run: `iterate-2026-12-22-chat-stays-reachable` · Type: change · Complexity: medium · Risk: starts Claude processes without a user act (rule 1, DO-NOT #5)

## Why

The operator works from the phone through Remote Control. On 22 December 2026 he restarted the Command Center to deploy; every chat process ended with the server and no chat came back by itself, so the phone lost all sessions until he wrote a message at the computer. The server log held no line about when or why a chat process ended, so the cause could only be reconstructed from process start times. A chat without an open browser tab also ends after 12 hours without activity, which is too short for work that is carried on from the phone the next day. And a chat on a Claude Code version newer than the tested one starts with a yellow warning that reads as "too old".

## Operator decisions (22 December 2026)

- D-1 After a restart of the Command Center, the chats that were running before it and had Remote Control on connect again by themselves. ("1. Ja")
- D-2 A chat stays open at least 24 hours.
- D-3 The version notice for a newer Claude Code is a problem to fix.

D-1 narrows the alternative that unit 3a rejected ("start a process at server start for every chat that had Remote Control on"): only chats whose process was alive when the server went down come back, never a chat that had ended before.

## Requirements

- R-1 **Record of running chats.** The server keeps a durable record of the chats that have a running Claude process: task id and whether Remote Control is wanted for it (the chat's own choice if it made one, else the setting). It is written when a process has started, when the wish changes, and removed when the server itself ends the process or sees it end (stopped by the user, idle limit, made room, handover to the terminal, process exit, spawn failure). It is NOT removed when the server shuts down or is killed: what is left in the record at start is exactly what ran when the server went away. The record lives in the Command Center's own data folder (never in a project, never in Claude's files), is written atomically under the store's lock rules (DO-NOT #6), and a missing, unreadable or foreign-shaped record reads as empty.
- R-2 **Reconnect at start.** After the server has started, each recorded chat whose wish is on is started again without a message, through the same path as "Connect now" of unit 3a (`startForRemote`: `--resume`, needs an earlier conversation, same gates, never stops another chat, never beside a terminal, refuses when the task view is not chat or the task is gone). At most two starts run at once and the rest follow. A recorded chat whose wish is off is not started and its entry is dropped. A chat that cannot be started is dropped from the record and the reason is logged; nothing is retried in a loop.
- R-1a **Grace for a process that ends by itself.** A process that ends by itself leaves the record five seconds later, not at once: a console signal or a tree kill takes the children down just before the server, and those chats must come back. An end the server makes itself (stop, idle limit, made room) removes the entry at once.
- R-2a **Loop guard keeps, but ages.** When three reconnect rounds fell within ten minutes, the next start skips the reconnect once and keeps the entries. Every entry carries the time it was last known running; an entry older than the idle limit is dropped at the next start and never started, also when other chats kept the record fresh. The same holds when the round itself could not be written durably: nothing starts in that server start, the entries are kept and age. A chat whose reconnect was refused or dropped loses its recorded mode and model; its next start is a user's own message and takes the Settings default.
- R-3 **The chat's own choice survives.** The choice a chat made for Remote Control (on or off against the setting) is read back from the record for the chats that come back. Amended after the plan reviews: every own choice, on or off, is kept durable and read back at server start, also for a chat that does not come back; restoring a choice starts no process.
- R-4 **Reconnect is not use.** A chat that came back this way counts as resting: its status is idle, no user message is added, no turn runs, and the activity clock of the idle limit starts at the moment it came back.
- R-5 **Idle limit 24 hours.** The default idle limit of a chat without a viewer is 24 hours. `SHIPWRIGHT_CHAT_IDLE_TIMEOUT_MS` keeps overriding it.
- R-6 **Lifecycle log.** The server log gets one line when a chat process starts (task id, whether by a message, by Remote Control or by the reconnect at start) and one when it ends (task id, reason from the existing end reasons, exit code or signal when the process ended by itself). Never the Remote Control address, never message text, never a path outside the task id.
- R-7 **Version notice.** `CHAT_VERIFIED_CLI` is 2.1.355 (live contract test of 22 December 2026: both chat files green). A version newer than the verified one starts with a quiet informational line "Claude Code <version> is newer than the version this chat was tested with (<verified>)." instead of a warning; a version that differs otherwise keeps the warning; below `CHAT_MIN_CLI` chat still refuses.
- R-8 **Docs.** Regression guard notes for rule 1 and DO-NOT #5 in `regression_guards.md` name this third start without a message and its bound (only chats alive at shutdown, wish on, two at a time); architecture update; the Settings help text of "Remote Control for every chat" says that chats that were running come back after a restart.

## Out of scope

- Reconnecting chats without Remote Control. They keep starting with the next message.
- Keeping a Claude process alive across a server restart (PTY-host style).
- The red live test of the assistants' answer route on 2.1.355 (`answer-route.live.test.ts`, timeout waiting for the picker): noted for its own look.
- The reconnect race after "Stop chat session" (unit 3b).

## Spec Impact

- **Classification:** modify
- **MODIFY:** FR-01.86, new criteria only (see `ac.json`); no existing criterion changes.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| chat manager on process start, wish change, end | server start (reconnect) | JSON record in the Command Center data folder |

Round-trip test required: write, restart the reader, read back; torn or foreign file reads as empty.

## Verification

Server vitest for record, reconnect, idle limit, log lines, version verdict. Browser test on the stand-in CLI: a chat with Remote Control on and a running process, server restarted, the chat shows as connected again without a message; one with Remote Control off does not come back. F0.5 runner: `npm.cmd --prefix client run test:e2e:chromium -- <chat specs>`.

## Risks

- A session that the user resumed in his own terminal during the restart is not visible to the gates (same accepted risk as "Connect now").
- Up to the process limit of chats start after a restart, each running the user's hooks; bounded by two at a time and by "alive at shutdown".
- A crash loop of the server would restart the same chats on every start; the record entry of a chat that fails to start is dropped.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** revise; the reconnect is sound in its gates, but a reconnected chat could come back in a wider permission mode and beside a process that still holds the session.
- **Findings:**
  - security, high, accepted: permission mode and model are recorded and restored; a missing or invalid mode starts in `default` (H-1).
  - concurrency, high, accepted: an unattended start is refused while a live process holds the session; the child's pid and start time are recorded (H-2).
  - completeness, medium, accepted: the record carries a last-alive time; a record older than the idle limit is skipped (M-1).
  - completeness, medium, declined: retries for refusals that pass by themselves; the operator's criterion says no retry, the quiet wait, measured again after each pause and capped at three minutes, covers the common case (M-2).
  - completeness, medium, accepted: an explicit "Remote Control off" is kept durable and restored (M-3).
  - concurrency, medium, partly accepted: a file per server port, the age limit and the live-process check; no cross-server registry (M-4).
  - completeness, medium, accepted: full-state writes, flush at shutdown (M-5).
  - completeness, medium, accepted: loop guard after three reconnect rounds in ten minutes (M-6).
  - completeness, medium, disclosed: at the process limit a chat used only from the phone is the first to make room; eviction order is unchanged in this unit and put to the operator (M-7).
  - low, disclosed: an interrupted turn comes back silently (help text says so; a notice is left for unit 3b); the idle clock restarts with each restart; order when places are short is not by recency.
  - low, accepted: the help text names the half minute before chats return.
- **Known limitations:** M-2, M-7 and the three low points above.
- **Status:** 7 fixed, 4 disclosed, 1 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** build option A; add a live-process check on the session id for the unattended start.
- **Findings:**
  - security, high, accepted: refuse the unattended start while a live Claude process holds the session id (read-only check of the CLI's per-process session files), plus an age limit on the record.
  - completeness, medium, accepted: loop guard for a chat that starts and then takes the server down.
  - completeness, medium, accepted: the brief wrongly said the wish is kept in the task store; corrected. The task row was not used for the record because the record is per server port, needs no task schema change, and a corrupt file harms nothing else.
  - completeness, low, declined: a single delayed retry for a temporary refusal (operator's criterion: no retry).
  - completeness, low, accepted: the Settings help text says an interrupted answer does not continue.
  - complexity-cost, low, disclosed: each restart restarts the 24 h clock; named in the guard note.
- **Known limitations:** no retry after a temporary refusal; the idle clock restarts with the server.
- **Status:** 4 fixed, 1 disclosed, 1 declined

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-22-chat-stays-reachable/architecture_brief.md`
- **Verdicts:** glm=approve · openai=revise
- **Smallest thing that would do (per reviewers):** as proposed (option A): one file written by the chat manager, read once at server start.
- **Findings:**
  - glm, low, accepted-and-fixed: record removal sits at the single place where a process end is handled.
  - glm, low, accepted-and-fixed: the reconnect start is logged distinctly; a loop guard was added on the internal reviewers' advice.
  - openai, medium, rejected-with-reason: persist only chats with the wish on. The record also has to carry a chat's explicit "off", its permission mode and model, so it keeps every running chat; chats with the wish off are never started by the reconnect.
- **Reconciliation:** the plan had rejected "start every chat with the wish on" (unbounded processes for tasks nobody uses) and "a host process that survives the restart" (a large change of process ownership; only an in-flight turn is lost). Both external reviewers and the internal reviewer chose option A as well. Decision: option A with the additions above.

## External Plan Review
- **Verdicts:** glm and openai: findings without a reject.
- **Accepted and built:** full-state writes with pending reconnect entries kept (openai 1, 2; glm 1); record changes tied to the process instance (openai 3; glm 3); the effective wish and the chat's own choice are stored separately and only a real own choice is restored (openai 4; glm 4); reconnect runs after the port is bound and the chat engine is ready (openai 5); allowlisted reason codes in the reconnect log (openai 6); one line at start with the number of entries read (glm 5).
- **Disclosed:** chats restarted together reach the idle limit together (glm 6).

## External Code Review
- **Reviewed commit:** `c4c78ade5`. **Verdicts:** openai revise, glm revise.
- **Accepted and fixed in `46820142d`:** a live registration on a reused process id keeps blocking the reconnect unless its own start time proves it stale (openai, high); mode and model are restored only for chats that are eligible to reconnect, and the staged values are cleared when a chat is dropped (openai, medium); the unattended starts run only after the round was written durably, otherwise the round is skipped with `round_not_recorded` and the entries are kept (openai, medium); `flush` returns at once when no record is attached (glm, low); the reconnect call logs one line with a code when it fails (glm, low); the quiet wait is re-measured in short steps (glm, low).
- **Rejected:** "the regression-guard and architecture notes are missing" (openai, glm). Both notes exist in this branch (`.shipwright/agent_docs/regression_guards.md`, `architecture.md`); the review diff was limited to `server/src`, `client/src` and `client/e2e`, so the reviewers could not see them.
- **Confirmation:** spec, code and doubt review passed again at `46820142d` without findings.
