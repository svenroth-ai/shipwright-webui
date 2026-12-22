# Iterate Spec: chat-composer-progress

- **Run ID:** iterate-2026-12-21-chat-composer-progress
- **Type:** change
- **Complexity:** medium (classifier: small with `touches_auth`; raised by the scout: the change spans the Remote Control store and its route, the settings route, the CLI line parser, the chat model both packages mirror, and five client areas)
- **Status:** in progress
- **Series:** follow-up unit 2 of the native-chat feature (FR-01.86; PRs #777 to #796)

## Goal

The operator used the chat of unit 1 for a day and named what still keeps him from working in it:

1. **Remote Control is a plain switch.** The same sliding toggle in the session's info panel and in Settings. The setting switches every chat, running ones included; a session can override it either way; the last action wins. No link to claude.ai.
2. **He must see that something is happening.** While Claude compacts the conversation the chat says so. While a turn runs, one line names the real command being run right now, and a status line shows a moving indicator and the elapsed time.
3. **Composer and menus.** No microphone. A smaller send button, more air around the text, real model names in the model menu, smaller menu text.
4. **Feed.** Links are clickable and teal, image previews survive a reload, a step's full command and result open in a panel on the right.
5. **Slash commands.** Every built-in command that works in a headless session is offered.

## Background (read at `origin/main` 19e694455)

- The setting `chatRemoteControl` is read at each process spawn only (`server/src/chat/chat-deps.ts:45`, `chat-manager.ts:190`); `RemoteStore.noteSetting` (`chat-remote.ts:81`) stores it, and `effective = wish ?? setting` (`:86`) is frozen per process at the spawn (E-7 of unit 1). A running process therefore never follows the setting. The operator switched the setting on and saw the session row unchanged.
- The session row (`client/src/components/external/mission/RemoteControlRow.tsx`) renders a pill and a link "Open in Claude"; Settings renders a native checkbox (`TaskViewSettingRows.tsx:71`).
- `system/status` lines are parsed only for `permissionMode` and otherwise ignored (`chat-protocol.ts:61`, `:193`); `compact_boundary` produces the notice "Conversation compacted" after the fact. During compaction the chat shows "Claude is working..." (`ChatFeed.tsx:166`). The operator stopped and resent his message five times because he could not see that the chat was compacting. Which line announces a running compaction is NOT measured yet: the builder measures it at the real CLI before writing the parser.
- The working line shows `meta.activity` (the CLI's `task_summary` text) when there is one (unit 1, AC94). It does not show the tool call being run.
- The model menu lists family names only; the pill already names family and version (`chatModelMode.ts`, `modelLabel`).
- The microphone lives in `ChatComposer.tsx`, `useChatSpeech.ts` and a notice in `ChatNotice.tsx`.
- The chat offers the built-in commands compact, context, usage, effort, mcp (`chat-commands.ts:12`).
- `DEFAULT_CHAT_MAX_PROCESSES = 8` (`chat-limits.ts:37`).

## Assumptions

1. Decided by the operator on 21 December 2026 (typed in the session): toggle only and no link, not even a small one; the setting switches all sessions and a session overrides, last action wins; the live line shows the real command and is replaced, never stacked; a status line with elapsed time and no random word list; the microphone is removed; the default limit of chats is 15.
2. "Last action wins" means: saving the setting (on or off) clears every session's own choice and applies the new value to every chat, running processes included. A later switch in a session is that session's own choice until the setting is saved again.
3. A chat without a process still connects with its next message; the row says so in one quiet line of text beside the toggle, not in a pill.
4. With the link gone, the Remote Control address no longer leaves the server: it is removed from the route's answer.
5. The panel on the right for a step is the last slice of the build. If no reusable pattern of the Mission tab exists for it, the builder reports that and the slice moves to the next unit; the other slices do not wait for it.
6. Which further built-in slash commands are offered is decided by a test at the real CLI; a command that does nothing headless is not offered.

## Acceptance Criteria

See `iterate-2026-12-21-chat-composer-progress/ac.json` (one removal, five changes, nine additions, all under FR-01.86).

## Engineering criteria

- E-1 `RemoteStore` gains one operation "the setting was saved": it clears every record's own wish, stores the setting, and for every record with a live process whose state differs from the new value writes the on or off request under the existing 30 s rules. The settings route calls it after a successful save and only when `chatRemoteControl` was part of the saved body. The spawn-time read stays.
- E-2 The route `GET /api/chat/:taskId/remote` answers without `url`. `safeRemoteUrl` and the address in memory go when nothing else reads them. The view gains what the toggle needs: `on` (the effective value), `pending` (a request is unconfirmed), `own` (the session chose itself).
- E-3 The toggle is the app's existing toggle component (the one "Use GPU acceleration" uses). No second toggle implementation. Test ids `env-rc-switch` and `settings-chat-remote-switch` stay; `env-rc-link` goes.
- E-4 The compaction state is a field of the chat's meta set by the measured CLI line and cleared by `compact_boundary`, by the turn's end and by the process exit. It is mirrored in both packages' types (no cross-package import).
- E-5 The live line is derived on the client from the items the model already has (the last running tool item, else thinking, else the CLI's activity text); the label comes from `chatToolSummary.ts` so the live line and the finished step show the same words. No new server field for it unless the model lacks the data.
- E-6 The status line's time runs from the turn's start as the server knows it, so a reload does not restart it at zero. Under `prefers-reduced-motion: reduce` and without `matchMedia` the indicator is still and the line is complete. Durations come from `client/src/lib/motion.ts`.
- E-7 Status line and the strip of running agents and shells (`ChatRunning.tsx`) never state the same thing twice.
- E-8 Removing the microphone removes its code, styles, tests and the notice; no dead export stays.
- E-9 Link colour meets 4.5:1 on the feed background in the light and the dark variant; links open in a new tab with `rel="noopener noreferrer"`; only `http`, `https` and `mailto` are links.
- E-10 Image previews after a reload read the image through the existing guarded file route; no new route that serves files by path.
- E-11 `DEFAULT_CHAT_MAX_PROCESSES` is 15.
- E-12 A CLI line that is not JSON and the stderr tail at the exit pass the same redaction as other notices before they are shown; the redaction also covers an address without a scheme of the form `claude.ai/...`.
- E-13 New rules in `client/src/styles/chat.css` go above the section for the chat in the Mission tab's middle column. Files stay under 300 lines.
- E-14 Every new or edited test is tagged with the criterion it proves.

## Spec Impact

MODIFY FR-01.86.

## Out of Scope

Loading older messages (unit 3). The 16 browser tests red on main (unit 4). A Codex chat adapter. Voice of any kind. Starting a process without a message.

## Affected Boundaries

- CLI stream to server (`system/status` during compaction): measured line, parser, fixture.
- Server to client: chat meta (compaction, turn start), Remote Control view (no address).
- Settings route to chat manager (the setting was saved).

## Confidence Calibration
- **Boundaries touched:** the CLI's stream-json status lines (compaction, model list in the `initialize` answer), the persisted settings value for Remote Control and its fan-out to running chats, the chat view sent over the socket (`ChatMeta`, mirrored in `client/src/types/chatWire.ts`), text that leaves the engine (stderr window, error texts, logs).
- **Empirical probes run:** measured at the real CLI 2.1.353: manual and automatic compaction both announce `status: compacting`, then a result, then the boundary; a failed compaction can come without a boundary, so the notice ends on the result. The `initialize` answer lists models with their resolved names. No CLI option sends earlier messages to the app when Remote Control is switched on later (R-11). Live contract test against the installed CLI: 16 passed after the first build.
- **Test Completeness Ledger:** 15 behaviours tested (all 13 criteria, the limit of 15, the redaction), 2 untestable with a closed reason code (history in the app: external service; live wire shape in CI: needs a logged-in CLI). 0 testable and untested. Machine-readable form in the run's entry.
- **Confidence-pattern check:** depth: two fix rounds, then code review and doubt review both empty at the final pin; the race the first fix round opened was found by review and is pinned by a test (R-12). Breadth: full suite green in WSL (server 8233, client 7057), browser gate 72 tests green, phone flows green. Not covered by a test here: behaviour of the Claude app itself.

## Revised after the four plan reviews (this section overrides everything above where they differ)

**Scope cut (internal architecture review: build smaller; two external reviewers: move the step panel).** This unit keeps goals 1, 2 and 3 and the by-catch. Goal 4 (links, image previews after a reload, the step panel) and goal 5 (slash commands) move to the next unit together with loading older messages. E-9 and E-10 and slices 6, 7 and 9 of the mini-plan do not apply to this unit.

- R-1 `settingSaved(on)` is the ONLY writer of the store's setting besides the boot read. `attach` loses its setting parameter and `readSettings` no longer calls `noteSetting`; a settings read that started before a save can never put the old value back. Test: a save that lands between the spawn's settings read and `attach`.
- R-2 `settingSaved` is reached only from the settings route's save, never from a read. It runs only when the saved value differs from the stored one. The route calls it through a `chat-registry` function that does nothing when the chat runtime is not installed, inside the save's lock and after the write, so two saves reach the store in the order they reached the file.
- R-3 `settingSaved` selects by ACTUAL state, not by the effective wish: for every record with a live process it writes the request when the state does not match the new value (connecting or connected against off, off against on) and always when the state is failed. A record without a process and without an own wish is deleted. A request that is still unconfirmed when a newer intent arrives never settles the newer intent: an acknowledgement or a timeout of an older request id is ignored. Tests: every start state including failed and failed-may-be-live, save while a request is pending, a session switch and a save in both orders, the same value saved after a failure, a process starting during a save.
- R-4 The view keeps `state`, `detail` and `mayBeLive` and loses only `url`. `on` is computed from the state: true for waiting, connecting, connected, and for failed with `mayBeLive`. The row keeps the line "may still be on". The store no longer keeps the address at all; the address tests become "the address is never handed out".
- R-5 One shared redaction function for every notice: it covers `https?://` and a scheme-less `claude.ai/...`. It is used for the Remote Control detail, a non-JSON CLI line and the stderr tail. Test: a synthetic Remote Control address is removed on all three paths.
- R-6 Compaction: measure a manual `/compact` AND an automatic compaction at the real CLI before writing the parser (an automatic one in a throwaway folder; whether the CLI offers a way to trigger it early is to be read in its documentation, not guessed). If the CLI announces a running compaction, parse it. A `system/status` line may carry the permission mode and the compaction status at once: both are read from the same line. `compacting` is cleared by the boundary, by a later status line with another or no status, by the turn's end and by the exit. If the CLI announces nothing for one of the two cases, nothing is inferred for that case: no guessed state from silence or timing; only a `/compact` the user sent through the chat may be shown, and the gap is reported.
- R-7 The live step is derived on the client from tool items WITHOUT a `task` (agents and background shells belong to the strip), else thinking, else the CLI's activity text. Exactly one place names the running step: the status line. The running group's headline stops naming it while the turn runs. Test: only one of the two shows it.
- R-8 The elapsed time lives in its own leaf component outside the live region (or `aria-hidden`), so a screen reader hears a change of step or a compaction, never a tick, and the feed's rows do not re-render every second. The time is computed from the server's `turnStartedAt` and corrected by the difference between the server's clock (sent with the meta) and the browser's. The status line goes when the turn ends or the process exits.
- R-9 New browser tests run by name in the gate, so they are told apart from the tests that are red on main.
- R-10 The settings switch states in words that it also switches running chats and chats switched by hand (criterion added).

## Internal Plan Review (opus-plan-reviewer, approve with changes)

Ten findings. Taken: 1 (a starting chat undoes a saved setting: R-1), 2 (false "off": R-4), 3 (selection by state: R-3), 6 (duplicate step: R-7), 7 (screen reader and re-render: R-8), 8 (parser swallows the line: R-6), 10 (wiring and redaction: R-2, R-5). Moved with their slices to the next unit: 4 (slash command safety list), 5 (image previews need their own guarded read by base name in the task's pastes folder, 8 MB), 9 (links: cause is not the autolink step; chat-only scheme policy).

## Internal Architecture Review (architecture-internal-reviewer, build smaller)

Option A for Remote Control and progress; the rest out. Taken as the scope cut above; the composer and menu work stays because it removes code (microphone) and is CSS. Findings 2 to 6 taken as R-6, R-10, R-2, R-4.

## Architecture Review

External, two models: both approve option A. GLM: gate the compaction field on the measurement (R-6), cut the step panel (done), removing the address is a one-way door (recorded here as deliberate: the operator asked for no link; restoring it is a rebuild). OpenAI: no findings.

## External Plan Review (glm no verdict line, openai revise)

OpenAI: in-flight requests and stale completions (R-3), automatic compaction measured separately (R-6), redaction in the shared path (R-5), attachment scope (moved with the image slice). GLM: save while pending (R-3), diagnose-then-fix slices (moved), elapsed time and exit (R-8), dedup rule (R-7), distinguishable browser tests (R-9), no other consumer of `url` (builder verifies).

## Added by the operator during planning (22 December 2026)

- R-11 The operator switched Remote Control on AFTER he had written messages; the Claude app on his phone then did not show those earlier messages. Whether the CLI hands earlier messages to the app when Remote Control is switched on later is unknown. The builder measures it at the real CLI in a throwaway folder: two turns, then the control request, and every line the CLI prints from then on; and reads the CLI's `--help` and the binary's strings around `remote_control` for an option that sends the history. If such an option exists and works, it is used. If not, nothing is faked (the chat never re-sends old messages as new ones), and the finding is reported so the operator knows that only the setting "for every chat" (on from the first message) gives a complete view on the phone. This item has no acceptance criterion; it is a measurement with a report.

## Code Review Round 1 (spec-reviewer pass; code-reviewer six findings, none blocking; external code review both revise)

All at commit 523a9a54f. Fourteen points went into one fix round. Rules that changed or were sharpened by it:

- R-1 (changed): the store is fed from EVERY successful settings read again, not from one boot read; `noteSetting` ignores every read once a save has happened. A single failed boot read would otherwise leave the store at off while the file says on, with no way to repair it by saving the same value. A read can still never undo a save.
- R-2 (sharpened): the settings route compares the persisted value before and after INSIDE the save's lock and calls the chat runtime only when they differ.
- R-3 (clarified): a save of the same value does nothing, also after a failure. A failed chat is retried with its own switch. The promised test starts from a failed chat.
- R-4 (sharpened): `pending` is true only while a request has no answer yet; a bridge that drops back to connecting leaves the switch usable.
- R-5 (sharpened): redaction runs BEFORE any truncation, so an address that straddles a cut cannot leak its tail.
- R-7 (sharpened): while the turn runs the group headline names no running step at all; agents and background shells are named by the strip, a foreground step by the status line; a running foreground tool wins over a newer unfinished thinking item.
- R-8 (sharpened): the live region stays mounted for the life of the feed, so the first step of a turn is announced.
- Left as is: `server/src/chat/chat-session.ts` is exactly 300 lines; the next added line there comes with a split.

## Code Review Round 2 and Doubt Review (round 2 is the last fix round)

At commit fb79878f8. The confirming code review found all six of its findings fixed and one new defect of the first fix round; the doubt review raised six doubts (one high, three medium, two low).

- R-12 (code review): the store's own "same value" early return goes. The route alone skips an unchanged value, inside the lock; at the store the operation always runs and is idempotent per chat. A read that sees the new file bytes before the save's continuation can therefore no longer swallow the save.
- R-13 (doubt 1, high): a switch-off that times out leaves the switch usable: `pending` is false after the timeout, a new switch-off can be sent, and a late confirmation of the first request still settles the chat to off.
- R-14 (doubt 2): a bridge line that says connected while the store says off or failed is evidence, not noise: the state becomes failed with "may still be on", the switch stands on. Nothing is resent by itself.
- R-15 (doubt 3): an explicit off chosen in a chat survives a switch of the view setting (`dropAll` keeps explicit off wishes). ACCEPTED and stated in the settings text: the store is memory only, so a restart of the Command Center resets every chat's own choice to the setting. Persisting own choices would need a new locked state file and is not part of this unit.
- R-16 (doubt 4): a message queued during a running turn does not end the scan for the running step.
- R-17 (doubt 5): the 16 KiB stderr window is cut at the first whitespace when it was truncated, before redaction; the scheme-less pattern accepts a port.
- Doubt 6, ACCEPTED: during an unanswered switch-off the row is marked busy, not settled; and when a task is taken away from the chat the record goes at once while the process is being killed. Both are windows of seconds, and in the second the row is no longer shown for a chat.

## Visual Review and Finalization Round

- **Two cosmetic defects seen in the first capture, fixed (56f00583b):** the Remote Control switch sat about 6 px above its label in the info panel; the composer's menus touched the viewport edge on the phone. Both are pinned by a class fence and a geometry assertion in the browser specs.
- **Visual review:** ten screens on desktop and phone, approved; recaptured and approved again after the refresh with main.
- **Confirming code review at 56f00583b:** one low finding, accepted and moved to the next unit: the helper `centre` in `client/e2e/flows/chat-remote.spec.ts` turns a missing bounding box into 0.
- **Lost test links:** 21 tests that carried FR-01.86 were deleted or rewritten on purpose (microphone removed, link and address removed, step naming and compaction parsing changed). Each is recorded as `tag-misfit` in the run entry; the code reviewer judges each one.
