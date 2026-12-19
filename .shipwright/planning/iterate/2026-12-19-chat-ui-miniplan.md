# Mini-Plan: chat-ui

Run: iterate-2026-12-19-chat-ui. Spec: `.shipwright/planning/iterate/2026-12-19-chat-ui.md`.

## 1. Files

New, client (`client/src/components/chat/`, every file under 300 lines, each with a test beside it):

| File | Role |
|---|---|
| `client/src/types/chat.ts` | verbatim mirror of the client-facing part of `server/src/chat/chat-types.ts` (modes, items, frames, error codes) |
| `chatReducer.ts` | pure: `applyFrame(state, frame)`; snapshot replaces, `item_added` / `item_updated` (`appendText`, `patch`), `status`, `turn_end`, `error`; drops frames whose `seq` is not newer than the state's |
| `useChatSocket.ts` | one WebSocket per mounted pane, URL like the terminal's, reconnect through `wsReconnectSchedule.ts` + `wsLiveness.ts`, frames batched per animation frame, `send(frame)` returns false while not open, no reconnect after `status: ended` with a final reason, refusal reason fetched by a plain GET of the same route after a failed connect |
| `chatGroups.ts` | pure: groups consecutive activity items (thinking, tool, decided permission / question / plan) into one group, text and user items stand alone |
| `chatToolSummary.ts` | pure: human one-liners for tool calls and group headlines |
| `chatRefusalText.ts` | pure: plain-language text per `ChatErrorCode` and `ChatEndReason`; a test fails when a code has no text |
| `ChatPane.tsx` | the pane: socket, feed, dock (permission card, notices, composer); decides nothing about mounting |
| `ChatFeed.tsx` | scroller (column flex, own overflow, `[&>*]:shrink-0`), reading column, stick-to-bottom + "jump to latest" |
| `ChatActivity.tsx` | the muted group line and its expanded steps |
| `ChatPermissionCard.tsx`, `ChatQuestionCard.tsx`, `ChatPlanCard.tsx` | the three request cards |
| `ChatComposer.tsx` | textarea, send / stop, attachments row, chips, mic |
| `ChatChips.tsx` | model and mode menus on the app's menu layer |
| `chatImages.ts` | upload to the paste route, thumbnails from local object URLs (revoked on removal and unmount) |
| `useChatSpeech.ts` | speech recognition wrapper; reports `unsupported`, `blocked`, `listening` |
| `chatViewMode.ts` | pure: `taskUsesChat(settings, task)` (setting is `chat`, runtime is not codex, no assistant claim) |
| `client/src/styles/chat.css` | all `.chat-*` styles, tokens only, imported from `index.css` |

Changed, client:

- `client/src/pages/TaskDetailPage.tsx`: the centre section renders `<TaskCenterPane>` (new small file `components/external/TaskCenterPane.tsx`) that holds today's terminal block unchanged and, when `taskUsesChat`, the lazy `ChatPane` instead. Net change in the page: fewer lines than today (the block moves out). Page tests for chat mode go to a new `TaskDetailPage.chat.test.tsx` (the existing test file is at its bloat ceiling).
- `client/src/components/external/PhoneTaskTabs.tsx`: label "Chat" in chat mode (test id unchanged).
- `client/src/components/external/MarkdownText.tsx`: `FencedCodeBlock` reads a new `CodeCopyContext` (default off) and renders `CodeCopyButton` (new file) when on. Other consumers do not provide the context, so their output is byte-identical (pinned by a test).

Changed, server (`server/src/chat/`):

- `chat-frames.ts` + `chat-session.ts`: `set_mode` / `set_model` without a process store the start value (AC-13); `chat-manager.ts`: one status on a resumed start, kill retry for every ended entry, no double kill, setting read again before the spawn. Tests beside them.
- `server/src/test/chat-types-mirror.test.ts`: text scan comparing modes, item kinds, frame discriminators and error codes of both files.

Docs: `CLAUDE.md` DO-NOT #3 (one line, at most 600 characters: a composer exists only inside `components/chat/`, mounted only in chat mode; spec 35 guards the default), `regression_guards.md` section for #3, `architecture.md` + `component_inventory.md` (new folder), `doc-sync.test.ts` token `ChatPane`, FR-01.86 in the spec.

E2E: `client/e2e/flows/chat-pane.spec.ts` (new), spec 35 unchanged.

## 2. Work breakdown (TDD, in order)

1. **Mirror and guard.** `types/chat.ts`, `chat-types-mirror.test.ts` red then green.
2. **Engine changes (AC-13).** Failing tests first in `chat-manager.*.test.ts` / `chat-session.*.test.ts`; then the four changes. Full `src/chat` suite green.
3. **Reducer and grouping.** Round-trip test: frames recorded from the server session tests (snapshot + updates for hello, write, ask, plan) applied in the client reducer equal the server's final snapshot. Out-of-order and duplicate `seq` ignored. Grouping and summaries as table tests.
4. **Socket hook.** With `FakeWebSocket` and fake timers: connect, snapshot, reconnect with backoff, no reconnect after a final end, refusal reason via GET, `send` false while closed, cleanup on unmount, stale socket ignored.
5. **Cards and activity.** Testing-library tests per AC-2, AC-3, AC-4 (single, multi, several questions, free text replaces on single, both on multi).
6. **Composer, chips, images, speech.** AC-5 to AC-8; speech and clipboard behind injected globals; touch detection through the existing input-mode hook.
7. **Pane, feed, refusal texts.** AC-9, AC-10, AC-12 (class fences for the scroller and the reading column).
8. **Mount.** `chatViewMode`, `TaskCenterPane`, page test: terminal mode renders no `chat-` id and no textarea; chat mode renders the pane and never mounts `EmbeddedTerminal`; settings still loading renders neither (no flash); Codex and assistant tasks keep the terminal. The header's launch flow in chat mode: `showTerminal()` and a pending auto-launch must not throw or loop without a terminal handle (test).
9. **Code copy.** Context off: `MarkdownText` output identical to before. Context on: button copies through `lib/clipboard.ts copyText`, failure is shown.
10. **Styles.** `chat.css`; run the style meta-tests (hardcoded colours, type scale, dead vars, touch scope, menus, scroll invariants, lazy stylesheets).
11. **E2E.** `chat-pane.spec.ts` on chromium and mobile-chromium against the stand-in CLI: hello (streamed text), write (card, allow, outcome line), write + deny, ask (pick and free text), plan, long + stop, queued message, reload with a pending card, mode chosen before the first message reaches the argv (`argv` trigger), image attach, refusal text for an untrusted folder, 390 px no horizontal overflow, default setting has no chat. The page is loaded from the harness URL; if the origin guard refuses that origin the spec loads the app from the server port, and the finding is recorded for unit 3.
12. **Docs and spec.**

## 3. Component hierarchy

```
TaskDetailPage
└─ TaskCenterPane            (terminal block as today | lazy ChatPane)
   └─ ChatPane               useChatSocket -> chatReducer state
      ├─ ChatFeed            chatGroups(items)
      │  ├─ user bubble / MarkdownText (CodeCopyContext on) / notice
      │  ├─ ChatActivity     group line -> steps
      │  └─ ChatQuestionCard · ChatPlanCard (pending, inline)
      └─ dock
         ├─ connection / refusal / microphone notices
         ├─ ChatPermissionCard (the oldest pending one)
         └─ ChatComposer     attachments · textarea · ChatChips · mic · send/stop
```

## 4. Data model changes

None persisted. Client state per pane: `{ meta, items, seq, connection, lastError }`. Server: `set_mode` / `set_model` before a process write `meta.mode` / `meta.model` of the session (already the source of the argv).

## 5. Test strategy

- Unit (vitest, jsdom): every new file; pure modules by table tests; components by behaviour, not by class names, except the two layout fences.
- Boundary: frame round trip client reducer vs server session; mirror sync guard; paste route answer shape.
- Server: the AC-13 tests in the existing chat suite.
- E2E (Playwright, isolated stack, stand-in CLI): step 11, both projects.
- Visual: the visual delivery review captures the task page in chat mode at desktop and phone; no existing baseline changes because the default page is untouched (the visual regression gate proves that).
- Every added or edited test carries `// @covers FR-01.86`.

## 6. Alternative approach

**A separate route `/tasks/:id/chat` with its own page** instead of a pane in the task page. Simpler to build and to test (no coupling to the terminal's focus, launch and tab logic) and no risk for the default page. Rejected: the operator asked for the chat in the place of the terminal, a second page would duplicate header, tabs, files and info panel or lose them, and unit 3 would have to move it anyway. The coupling risk is handled by moving the terminal block into `TaskCenterPane` unchanged and by the page tests of step 8.

**Reusing the Mission feed components (`mc-*`)** for the chat feed, as the spike did. Rejected for the feed itself: they belong to a read-only activity view with its own token scope and guards; sharing them couples two screens with different jobs. `MarkdownText` is shared, nothing else.

## Open risks carried into the build

1. **Origin guard vs the E2E harness port.** Not tested yet whether a page served from the harness client port may open the chat socket. Step 11 finds out; fallback is loading the app from the server port.
2. **Terminal-coupled page logic.** Focus hotkey, pending auto-launch and deep links assume a terminal handle. Step 8 pins that they are inert in chat mode.
3. **Speech recognition** cannot be exercised in the headless browser; it is covered by unit tests with an injected fake and by the operator on a phone.
4. **Size.** About 20 new files; if the build shows the page mount needs more than the planned move, the mount is the part that stays and polish items (c) to (f) are the ones that could slip, to be reported, never silently.

## Amendments after the plan reviews (binding)

- The spec's section "Engineering criteria added by the plan reviews" (E-1 to E-23) is part of this plan. Where it contradicts a line above, the spec wins: in particular `useChatSocket` reconnects on every close (E-2), stops on a known refusal (E-3), and the reducer resets its sequence baseline on every snapshot (E-5).
- Work order changed: step 8 (mount, eligibility, launch buttons, settings loading and error, spec 35) is done directly after step 1, before the engine changes, because it decides whether the default page stays untouched.
- Engine additions beyond AC-13: `ping` / `pong` (E-1), status frame for stored start values and refusal while `starting` (E-6), kill retry cap (E-7); one server test for a refused image upload with its code.
- `MarkdownText`: one context `ChatMarkdownContext` (copy at block level, images as links), default off; `CodeCopyButton` is the only new file there.
- New files: `ChatNotice.tsx` (connection, refusal with "Try again", setting changed, microphone note), `chatPasteText.ts` or a second table in `chatRefusalText.ts`, `client/src/test/chat-folder-import-fence.test.ts`.
