# Mini-Plan: chat-task-integration

Spec: `.shipwright/planning/iterate/2026-12-19-chat-task-integration.md`. Run: iterate-2026-12-19-chat-task-integration.

## 1. Files

Server
- `server/src/core/actions-substitute.ts`: extract the text assembled for `{task.initial_prompt}` and for `{task.description?}` into an exported pure function that returns the unquoted start text; the template substitution calls it and quotes the result as before.
- `server/src/external/launch/*-branch.ts` (action-substitution, phase-task, campaign, campaign-step, master-run, legacy-fallback) and `branch-dispatch.ts`: the branch result gains `startText?: string` (unquoted; absent when the command carries no positional prompt, e.g. a resume).
- `server/src/external/launch/chat-target.ts` (new): decides the launch target for a task (`chat` when Settings `taskView` is `chat`, runtime Claude, no claim; else `terminal`) and performs the chat start through an injected dep.
- `server/src/external/launch/routes.ts`: after the branch result and the runtime chokepoint; not for `dryRun`; not for a claim-authorized launch. Target chat: call the chat start; on refusal answer 409 with the chat's refusal code and patch nothing; on success patch as today and answer `{ task, commands, target: "chat", started: boolean }`. Target terminal: answer as today plus `target: "terminal"`.
- `server/src/chat/chat-manager.ts` + `chat-wiring.ts`: `startFromServer(taskId, text, startId)`: runs the same checks and single-flight start as a `send` frame and adds the user message with a server-made client id derived from the task id and a per-launch key, so a repeated launch call is dropped by the existing same-id rule. With empty text: runs the start checks only (so a refusal is reported) and starts nothing.
- `server/src/external/assistant-start/wiring.ts`: the launch refusal `chat_session_running` stays for target terminal; for target chat a live chat is not a refusal: the launch is answered `started: false` and sends nothing.
- `server/src/types/` + `client/src/types/`: response type mirror.

Client
- `client/src/components/settings/TerminalSettingsCard.tsx` (+ a small `TaskViewSettingRow.tsx`): the switch; `useSettingsSummaries.ts` line for the phone list.
- `client/src/hooks/useLaunchTask.ts`, `client/src/lib/externalApi.ts`: carry `target` / `started`.
- `client/src/components/external/TaskDetailHeader/LaunchCTA.tsx`: in chat view enabled, label "Start", calls the launch, then shows the chat tab; no prewarm, no coordinator dispatch. `ResumeCTA.tsx`: unchanged for terminal. `mission/MissionTopRow.tsx` `ctaFor`: in chat view `resume` becomes `none`.
- `TaskDetailHeader/headerMenuModel.ts`: no "Copy Resume command" in chat view.
- `TaskDetailHeader/LaunchFailureRecovery.tsx` + `LaunchFailureNotice.tsx`: chat view shows one action "Start again".
- `mission/DesignGateDecision.tsx`: chat view shows "Open chat" (switches to the chat tab).
- `pages/inbox/InboxCard.LeadQuestion.TerminalDiscuss.tsx`, `TerminalLaunchButton.tsx` and every other prewarm caller: no terminal prewarm when the launch answered `target: "chat"` or, where no launch is involved, when the setting is chat and the task can run as a chat.
- `pages/TaskDetailPage.tsx`: the pending auto-launch hand-over is dropped for `target: "chat"` regardless of the page's own view decision (the server has already started the chat); if the page decided `terminal` but the server answered `chat`, the reload notice is shown.
- Tests beside each file; `client/e2e/flows/chat-start.spec.ts` (new); `chat-pane.spec.ts` E-12 case rewritten.

Docs: CLAUDE.md rule 1 wording stays true (the spawn stays in `server/src/chat/`); `regression_guards.md` #3 detail, `architecture.md`, `component_inventory.md`; FR-01.86 ACs.

## 2. Work breakdown (TDD, in order)

1. Start text: round-trip test per launch intent (the unquoted start text equals the last positional argument of the posix command, parsed back), then the extraction. Command strings byte-identical (existing launch route tests are the guard).
2. `startFromServer` in the engine with tests: fresh start writes one user message; same start id twice writes once; refusal codes surface; empty text starts nothing.
3. Launch route target: tests for chat started, nothing to send, refusal (no patch), dry run untouched, claim-authorized untouched, Codex and claimed tasks terminal, setting terminal unchanged.
4. Client launch result plumbing and the page hand-over rule.
5. Header: Start, no Resume, menu entry; failure notice; design-gate card.
6. Prewarm callers.
7. Settings switch.
8. Browser spec; docs; live contract test step for a namespaced slash command with arguments (manual run, recorded).

## 3. Component hierarchy

Unchanged. The chat folder gains no importer: Start lives in the header and talks to the server; the chat pane learns of the message through its own socket.

## 4. Data model changes

None persisted. Launch response gains two fields. No settings schema change (`taskView` exists).

## 5. Test strategy

Unit and route tests as listed; one new browser spec on the isolated stack with the stand-in CLI (its echo shows the received first message, which proves the start text end to end); unit 2 specs and spec 35 unchanged except the E-12 case.

## 6. Alternative approach

A separate route `POST /api/chat/:taskId/start` and a chat-aware client at every entry point. Rejected: nine client entry points would each have to choose the endpoint, and one forgotten caller leaves a task "Awaiting launch" with nothing running, which is exactly today's defect. One server decision covers callers that do not know about the chat.

## Open risks carried into the build

- A custom action whose template writes its slash command literally has no separable start text. Plan: for such an action the start text is built from the action's `slash_command` field plus parameters and description when that field is present; otherwise the launch for target chat is answered with a clear refusal ("this action can only start in a terminal"). To be confirmed against `actions-substitute.ts` in step 1.
- A plugin-namespaced slash command with arguments as a chat message is proven only for a bare command so far (live contract step 10). Step 8 proves it or the unit stops and reports.
- The page and the server decide the view separately (page once per mount, server per launch). The response field is the tie-breaker.

## Amendments after the plan reviews (binding)

The spec section "Engineering criteria added by the plan reviews" (E-1 to E-19) overrides this plan where they differ. In particular:

- Work order starts with E-13 (live contract test), then the start text and round trip (E-4, E-5), the server entry (E-6), the target rule and the route (E-1, E-2, E-7 to E-10), the prewarm answer (E-11), the settings keys (E-12), then the client (E-3, E-14 to E-18), docs (E-19).
- Section 1 "started: false for a live chat ... in wiring.ts" is replaced by E-2. "answer `{ task, commands, target, started }`" is replaced by E-3 (no commands for target chat). "a server-made client id derived from the task id and a per-launch key" is replaced by E-6.
- The open risk on custom actions is closed by E-4: no rebuild from metadata; non-reproducible templates stay on the terminal.
- New files: `server/src/chat/chat-server-start.ts`, `server/src/external/launch/chat-target.ts`, `client/src/types/launchResult.ts`, `client/src/lib/chatRefusalText.ts` (moved), `client/src/components/settings/TaskViewSettingRows.tsx`.
- Additional client files: `BubbleTranscript/AnswerInTerminalButton.tsx`, `hooks/useContinuePipeline.ts`, `TerminalLaunchButton.tsx`, the six session-storage writers, `contexts/TaskViewContext.tsx`, `components/chat/ChatPane.tsx` (empty hint, trust button through props from the mount file).
