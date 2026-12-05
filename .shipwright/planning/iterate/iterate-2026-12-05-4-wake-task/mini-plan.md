# Mini-plan: wake task in the WebUI (FR-01.78)

## Goal
Leadwright's daemon can create, start, watch and close a wake task through the WebUI's existing external API; the operator sees it only on the assistant page.

## Steps (as built, TDD)
1. **Create gate** (`external/tasks/wake-create.ts`, `create.ts`): `leadTaskKind:"wake"` needs the daemon token (`x-leadwright-daemon-token`, verified by the existing constant-time check); no token, a wrong token or a browser is refused 403 before anything is stored. Other kinds keep today's rule (kind dropped). A wake needs no project and no cwd (project `unassigned`, cwd defaults to the leads folder).
2. **Idempotency, any kind** (`core/task-idempotency.ts`): key `<kind>:<assistant>:<id>` plus a SHA-256 of the canonical body (sorted keys, key excluded) stored on the task row in `sdk-sessions.json`. Same key and body: 200 `reused:true`. Same key, other body: 409. The check and the insert run under the one in-process create path, so two equal concurrent creates make one task; the row survives a restart.
3. **Start route**: accepts a claimed `wake` row; the launch-spec check (`launch-spec-check.ts`, `launch-spec-rules.ts`) is rewritten for Leadwright CLI contract version 2: `allowedTools` are permission rules (exactly `Bash(lwcli *)`, bare tool names, `Write/Edit(<folder>/**)` only on the assistant's cwd or its `writeRoots`), `shimPath` must be a `.lwcli` file in the task-settings folder, `permissionMode` `default|dontAsk`, the row's kind must equal the spec's kind. `claudeArgv` passes each rule as its own argument (a rule holds spaces; a folder may hold a comma) and the pinned mode.
4. **Verified caller**: `start-auth.ts` sets `startCaller` (`daemon` after a verified token, `operator` after both browser guards) in the request context; start and liveness read it and answer 401 `caller_unverified` if it is missing. No route re-derives it from a header.
5. **Liveness** answers `lastActivityAt` (later of last pty output and operator input; null without a terminal here).
6. **Close**: a new `POST /api/external/tasks/:id/wake-close` that only the daemon token may call (task saved done first, then the pty is ended, so no interruption is recorded); the existing token-less `/close` (used by `lwcli task done` inside the session and by the board) keeps its behaviour and additionally ends the terminal of a wake task 1.5 s after answering.
7. **Client**: `hideWakeTasks` in `useExternalTasks` (board, backlog, inbox never see a wake); `AssistantWakeNow` under Doing now: running with a terminal link, starting, stuck (not done, no live terminal, older than 10 minutes).
8. **Retention**: done wake tasks are hidden at once; creating a wake task prunes the oldest done wake tasks of that assistant beyond 60 (row only, never a transcript).
9. **Vendor**: re-vendor all eight Leadwright schema/contract files from Leadwright `4a927cc`; client contract version 2; `types/leadwright-vendor-revision.ts` records the vendored revision and the minimum compatible revision (`4a927cc`, contract version 2) with a test; `json-schema-subset` gains `minItems`.
10. Contract file `start-in-terminal.contract.json` version 2 (wake kind, `lastActivityAt`, `caller_unverified`, wake create/close sections) with its drift test; a gated live test (temp folders) for start time and the daemon close.

## Answers recorded
- Create and start need no project or backlog entry; the create route had no token check at all before this change (the external API relies on same-origin/loopback), so the wake kind is the first create that checks a token, in the route handler.
- Pruning: keep the newest 60 done wake tasks per assistant (three days at the daily brake of 20), remove older ones on the next wake create.
- Stuck rule: not done, no live terminal in this server, created 3 or more minutes ago. Wake tasks are hidden by the server list (`?kind=wake` opts in), never pruned while their terminal runs, never offered for restart from the inbox, and only the daemon starts them.

## Risks
Grandfathered files must not grow (`sdk-sessions-store.ts`, `externalApi.ts`): the new logic sits in new modules. Windows argv quoting of rules is proven through node-pty's own command-line builder.
