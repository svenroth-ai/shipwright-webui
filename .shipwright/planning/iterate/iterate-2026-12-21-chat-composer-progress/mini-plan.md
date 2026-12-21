# Mini-Plan: chat-composer-progress

Spec: `.shipwright/planning/iterate/2026-12-21-chat-composer-progress.md` (criteria in `ac.json` beside this file).

## Slices, in build order (tests first in each)

1. **Remote Control follows the setting.** `RemoteStore.settingSaved(on)`: clear every record's own wish, store the setting, and for each record with a live process whose effective value changed write the on or off request under the existing 30 s rules. The settings route calls it after a successful save that contained `chatRemoteControl`. The route's answer loses `url` and gains `on`, `pending`, `own`. Tests: store unit tests for every start state (off, waiting, connecting, connected, failed, own off, own on), route test, settings route test.
2. **Toggle.** Session row and settings row use the app's existing toggle component. Link and pill removed. One quiet text line for "connects with your next message" and for a failure text. Tests: component tests, browser flow `chat-remote.spec.ts` updated.
3. **Compaction.** Measure at the real CLI which line announces a running compaction (run `/compact` in a throwaway session in an empty temp folder, log every line). Parser event, meta field `compacting`, cleared by `compact_boundary`, by the turn's end and by the exit. Fixture line for the stand-in CLI, synthetic. Client: the working line says "Compacting the conversation". Tests: parser, reducer, live contract test gains the step, browser flow.
4. **Live line and status line.** Client-side derivation of the current step from the running tool item (label from `chatToolSummary.ts`), else thinking, else the CLI's activity text. One line, replaced, truncated with an ellipsis, full text in `title`. Status line: indicator, elapsed time from the server's turn start (new meta field `turnStartedAt` if the model has none), current step. One element together with the working line; the strip of agents and shells stays separate and the status line never repeats an entry of it. Reduced motion: still indicator. Tests: derivation unit tests, component tests with fake timers, browser flow incl. reload.
5. **Composer and menus.** Remove the microphone (component code, hook, notice, styles, tests). Send button 32 px (44 px on touch), spacing, menu entries with family and version from the same function as the pill, smaller menu text. Tests: component tests, contrast and size guards updated.
6. **Feed.** Links: reproduce first in a real browser why none render (autolinks of bare addresses need `remark-gfm` autolink literal; check the sanitising and the CSS that may strip the look), then fix; teal token with 4.5:1 in both variants; `target=_blank`, `rel`. Image previews after a reload: find why the preview is lost (history items carry the saved path, the preview is an object URL that dies with the page) and serve it through the existing guarded file route.
7. **Slash commands.** Test each candidate at the real CLI headless; add those that work to `OFFERED_BUILTINS`; list the others in the report.
8. **By-catch.** Default limit 15; redaction of a non-JSON line and the stderr tail; stray `@covers` comment.
9. **Step detail on the right** (last; see assumption 5 of the spec). Reuse the Mission tab's pattern for opening a detail beside the main column; on a phone the step opens in place as today.

## Alternative considered

Push the live step from the server as a new meta field instead of deriving it on the client. Rejected: the items already carry the running tool call, a second source could disagree with the finished step's label, and every attached page would receive an extra frame per tool call.

## Risks

- The compaction line is unmeasured; if the CLI announces nothing while it compacts, the state can only be inferred (a `/compact` the user sent, or an `init` after a long silence). Then only the user-sent case is shown and the gap is reported.
- Clearing every session's own choice on a save of the setting may surprise a user who switched one session off on purpose. That is the operator's stated rule (last action wins).
- The diff is wide. The PR review gate caps the diff at 200k characters; slice 9 is the one to move out if the cap is near.
- Visual baselines in CI are Linux only; a changed composer shifts baselines of the chat screens.
