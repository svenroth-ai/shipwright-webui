# Mini-Plan: chat-commands-mission

Spec: `.shipwright/planning/iterate/2026-12-20-chat-commands-mission.md`. Tests first in every step.

## Steps

1. **Pure command module (server).** `chat-commands.ts` with `readCommandLists(initObject)` (E-1) and `offeredCommands(lists)` (E-2), the known built-in names and the proven subset as two constants. Table tests: malformed lists, over-long names, terminal names dropped, unknown built-in hidden, skill versus command, colon names, cap, order.
2. **Parser and reducer.** The start-line event carries the three lists; `conversation_reset` and `session_title_changed` become ignored types (E-7); the reducer hands the offered list to the session; the compact sequence produces one quiet item and no bubble (E-6); session id mismatch ends the chat (E-7, after reading what happens today). Tests with the in-process fake child and hand-written lines modelled on the probe output.
3. **Session, manager, wire.** `commands` frame and snapshot field (E-3), mirrored types, the per-folder memory in the manager (E-4), the refusal of the session-clearing command on both entry paths (E-5). Tests: frame sent once per change, snapshot carries it, second task in the same folder gets it before its start, a different folder does not, refusal leaves the CLI stdin untouched.
4. **Stand-in CLI** advertises the fixed set and plays the compact sequence (E-11).
5. **Client state.** Reducer keeps `commands`; a quiet feed item for "Conversation compacted"; refusal text for the new code.
6. **Client list box.** `useSlashSuggest.ts` (pure matching and the open, closed, dismissed state) and `ChatCommandMenu.tsx`; wiring in `ChatComposer.tsx` key handling (E-8, E-9, E-10); styles in `chat.css` (44 px rows on coarse pointers, inner scroll, opens upward). Component tests for every AC-1 to AC-5 behaviour and the Enter-does-not-send rule on both pointer kinds.
7. **Browser flow** `client/e2e/flows/chat-commands.spec.ts`: list after the first answer; narrowing; Enter accepts and does not send; Escape; tap on a phone viewport keeps the focus and the 44 px rows; `/clear` refused with the text kept; `/compact` shows the quiet line; a second task in the same folder has the list before its first message; terminal view unchanged (spec 35 stays green).
8. **Live contract test** steps of E-12, run once against the installed CLI, two fixtures recorded and read.
9. **Carried-over corrections** (E-15) and the regression guard notes (`regression_guards.md`, `architecture.md` Architecture Updates) for the new refusal and the command filter.

## Alternative considered

Scan `.claude/commands`, `.claude/skills` and the plugin folders on the server and build the list without Claude. It would give a list before the first message and survive a restart. Rejected: the app would have to re-implement Claude's discovery rules (user, project and plugin scopes, enabled plugins, the `--plugin-dir` folders), it would drift with every CLI release, and it cannot know which built-in commands exist. The remembered list per folder (E-4) covers most of the gap at a fraction of the cost.

## Risks

- The lists in the start line are not a documented contract. Mitigation: missing lists mean no suggestions, nothing else breaks; the live contract test pins them.
- Keyboard handling in the message field is where unit 2 had its subtle bugs (Enter on touch, input method composition). Mitigation: E-9 with tests on both pointer kinds, browser flow on a phone viewport.
- The compact sequence was observed once. Mitigation: recorded fixture replayed through the real parser and reducer.

## Revision after the plan reviews

The engineering criteria in the spec (E-1 to E-19, revised) replace the E-numbers cited in the steps above. Changes to the steps:

- Step 1 reads the answer of the `initialize` control request, not the start line's lists.
- Step 2: bound session id and its end reason; `conversation_reset` and `background_tasks_changed` ignored; `compact_boundary` becomes an info notice; the replay rule of E-10; local-command output visible (E-11).
- Step 3: the folder memory is its own module; the refusal runs before the process is ensured on both paths; no client change for the quiet line (the info notice exists).
- Step 6: the list sits in the layout flow above the input box.
- Step 8: second live test file; the whole existing contract is re-run with the `initialize` request; settings-file guard; stop and report if the contract or a session-id check fails.
