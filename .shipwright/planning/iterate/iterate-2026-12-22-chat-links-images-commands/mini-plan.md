# Mini-Plan: chat-links-images-commands

Spec: `.shipwright/planning/iterate/2026-12-22-chat-links-images-commands.md` (criteria in `ac.json` beside this file).

## Slices, in build order (tests first in each)

1. **Leftovers of unit 2.** `centre` helper asserts a non-null box; the stub at `ChatComposer.test.tsx:182` is cleaned with `vi.stubGlobal`; a phone browser test proves the field is empty after a send.
2. **Links, reproduce first.** A browser test on the stand-in CLI renders a reply with a markdown link, a bare address and a link with an unknown scheme, and a user message with an address; it records what the browser computes (tag, href, colour). Then: user text is split by a pure function into text and `http(s)` links (no HTML parsing), rendered as `<a target="_blank" rel="noopener noreferrer">`; in Claude's reply a link whose address the renderer blanks is rendered as its text. All in the chat's own component set and `chatMarkdown.tsx`; `MarkdownText.tsx` is not grown. Contrast test for the link on the user bubble in both variants.
3. **Commands.** `OFFERED_BUILTINS` gains recap, goal, skill-doctor, reload-skills. A refuse list beside the clear check holds usage-credits with its own refusal code and text. The stand-in CLI learns the four commands. Tests: list, refusal at all three call sites of the clear check, browser test for one new command.
4. **Image route.** `GET /api/chat/:taskId/image/:name` in a new file `server/src/chat/chat-image-route.ts`: name pattern from `image-paste.ts`, membership in the session's user-item images, `imageInPastes`, size cap, magic-byte content type, `nosniff`, one 404 for every refusal. Client: `urlFor` falls back to the route; a failed load shows the marker. Tests: every refusal branch (pattern, not a member, other task's image, symlink out of the folder, too large, wrong magic bytes, file gone), the happy path, the client fallback, a browser test with a reload.
5. **Start without a message.** New file `server/src/chat/chat-remote-start.ts`: the operation "start for Remote Control" reuses the send path's spawn (same argv builder with `--resume`, same gates, same cap accounting, never evicts) and writes `initialize` plus the Remote Control request. Called by the Remote Control route on switch-on and by the socket attach when the setting is on. Refusals leave the row at "Connects with your next message". Model and command list come from the `initialize` answer. Tests: each refusal (no conversation, no free slot, terminal live, assistant's task, Codex task, terminal view), no second start while one is starting, two tabs attach at once, the stand-in CLI answers without a message, idle rule counts from the start; browser test: reload a resting chat with the setting on and see the switch connected without a message.
6. **Docs.** Regression guard note for rule 1 and DO-NOT #5 in `regression_guards.md` (one line in CLAUDE.md only if a rule's wording changes), architecture update, decision record.

## Alternative considered

Serve images through the existing project file route. Rejected: it resolves below `project.path` only, the pastes folder is outside the repo by default (DO-NOT #33), and it caps at 5 MiB against the 8 MiB paste cap; widening it would open every project file route to a second root.

Start the process when the server starts, for every chat that had Remote Control on. Rejected: many Claude processes at boot, each running the user's hooks, for tasks nobody looks at; and it would resume sessions as a pure side effect (DO-NOT #5).

## Risks

- Start on attach resumes a session because a page was opened, not because a message was sent. A session that is live in the user's own terminal outside the WebUI is not visible to the gates (the same holds for a message today). The rule against resuming as a side effect (DO-NOT #5) is the one to weigh.
- Opening many chats with the setting on fills the process limit with idle processes; later real chats then make room by stopping the oldest idle one (existing rule). The start itself never stops anything.
- The image route reads from a folder outside the repo by a name from the URL; the name pattern, the membership check and the realpath guard each have to hold alone.
- Whether the phone lists a resumed session before its first new turn is measured only as bridge state `connected`, not at the phone.
- Three server files are at the 300-line limit; new code must live in new files.
