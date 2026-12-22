# Iterate Spec: chat-links-images-commands

- **Run ID:** iterate-2026-12-22-chat-links-images-commands
- **Type:** change
- **Complexity:** medium (classifier: small, no flags; raised by hand: a new read route serves files from a folder outside the repo, and a chat process can now be started without a message, a new way into the one permitted Claude spawn)
- **Status:** in progress
- **Series:** follow-up unit 3a of the native-chat feature (FR-01.86; PRs #777 to #802). Unit 3b (load older messages, step detail panel) follows.

## Goal

In the chat, web addresses are links the user can click, a sent image is still shown after a reload, four more built-in commands are offered, and a resting chat is reachable from the phone without a dummy message.

## Background (read at `origin/main` aed66b18f; measured at CLI 2.1.353 on 22 December 2026)

- Links. `MarkdownText.tsx:112-137` renders an `<a target="_blank" rel="noopener noreferrer">` for a link in Claude's reply and `chat.css:41` colours it with `--chat-link` (teal in both variants; unlayered, so it beats Tailwind's `.text-info`). The operator still saw grey text that is not clickable. Two causes found in code: the user's own message is plain text (`ChatFeed.tsx:104`, class `chat-user-text`), so an address in it is never a link; and an address with a scheme the renderer does not allow is blanked by `defaultUrlTransform` (`MarkdownText.tsx:185-192`), which leaves a link-looking `<a href="">`. Neither was rendered in a browser yet: the build reproduces first.
- Images. A sent image is a base name in `images[]` of the user item (`chat-session.ts:206-212`; history: `chat-history.ts:60-71`). The page shows a local object URL (`chatImages.ts:80`) and after a reload only the marker `chat-image-marker`. Files live in the pastes folder of the task's project (`chat-wiring.ts:79-82`), by default outside the repo; `imageInPastes` (`chat-image-check.ts:13-26`) guards attaching with `realPathGuard`. The existing file route serves only below `project.path` and caps at 5 MiB, the paste cap is 8 MiB. Retention keeps the last 20 files (`routes.ts:34`).
- Commands. `OFFERED_BUILTINS` (`chat-commands.ts:14`) = compact, context, usage, effort, mcp. Only the clear command is refused (`chat-clear-check.ts`). Measured headless: `/recap`, `/goal`, `/skill-doctor`, `/reload-skills` answer locally with text and change nothing outside the session. `/output-style`, `/autocompact`, `/model` with an argument persist a setting; `/rename` would fight the WebUI's own title; `/list-agents` lists the user's other sessions; `/usage-credits` opened a browser window on the machine that runs the CLI; `/status`, `/help`, `/permissions`, `/hooks`, `/export`, `/memory` and others answer "isn't available in this environment".
- Start without a message. Measured: a process started exactly as the chat starts it, with `initialize` and the `remote_control` request and no user message, stays alive, and the bridge reports `connected` 4.3 s after the spawn. `system/init` arrives only with the first message. No session file exists until the first turn. Not measured: whether the phone lists a session that has no session file yet; whether it stays connected beyond 60 s.
- Today a chat process starts only with a message (`chat-manager.ts`), and with Remote Control wanted and no process the row says "Connects with your next message" (FR-01.86.AC86).

## Assumptions

1. The operator asked for "reach a resting task from the phone" on 22 December 2026 ("Nimm 1 noch in 3a"). A resting task is a chat with an earlier conversation and no running process. A chat that never had a conversation is left alone: it has no session file, and whether the phone lists it is unmeasured.
2. Starting without a message happens in two cases only: the user moves the switch of that chat to on; or the setting "Remote Control for every chat" is on and the user opens that chat's page. It never stops another chat to make room, and it passes the same gates a message passes (no terminal beside it, no assistant's task, no Codex task).
3. The operator's remaining visual points from his review of unit 2 arrive during this unit and are added to this spec under their own heading.
4. Commands that persist a setting, rename the session or expose other sessions stay out of the list, as criterion AC40 already says.

## Acceptance Criteria

Recorded in `iterate-2026-12-22-chat-links-images-commands/ac.json` (one changed: FR-01.86.AC86; seven added).

## Engineering criteria

- E-1 Image route `GET /api/chat/:taskId/image/:name` in `server/src/chat/`, behind the chat guard already on `/api/chat/*`. The name must match the paste name pattern exactly (`img-<digits>-<8 hex>.<png|jpg|jpeg|gif|webp>` as `savePastedImage` writes it; take the pattern from `image-paste.ts`, do not write a second one). The name must be one of the `images[]` of a user item of THIS task's chat session; otherwise 404. The file is resolved with `imageInPastes` (realpath, regular file, inside the pastes folder); otherwise 404. One answer for every refusal (404, no detail), so the route does not tell which names exist.
- E-2 The answer: content type from the file's magic bytes (the sniff `image-paste.ts` already has), never from the name; `X-Content-Type-Options: nosniff`; `Cache-Control: private, max-age=3600`; `Content-Disposition: inline`; size checked against the 8 MiB paste cap before reading; a file that fails the sniff is refused.
- E-3 Client: `ImagePreviews.urlFor(name)` falls back to the route's address when no local object URL exists. When the image fails to load (pruned, refused) the bubble shows the existing marker. No new dependency.
- E-4 Links in Claude's reply: an address the renderer would blank (not http, https or mailto) is rendered as its plain text, never as an `<a>` without a target. This is decided in the chat's own component set (`COMPONENTS_FOR_CHAT`), so Mission and the transcript view do not change. `MarkdownText.tsx` has 17 lines to the 300-line limit: put new code in `chatMarkdown.tsx`.
- E-5 Links in the user's own message: `http://` and `https://` addresses in the plain text become `<a target="_blank" rel="noopener noreferrer">` with the chat link colour for a bubble; everything else stays text. A small pure function splits the text (no HTML parsing, no `dangerouslySetInnerHTML`); trailing punctuation is not part of the address. Contrast of the link on the user bubble is at least 4.5:1 in both variants (extend `chat-colours.contrast.test.ts`).
- E-6 Commands: `OFFERED_BUILTINS` gains `recap`, `goal`, `skill-doctor`, `reload-skills`. A refuse list beside the clear check holds `usage-credits`: the chat does not pass it to Claude and says why, in the same way as the clear command (own refusal code). The stand-in CLI learns the four commands.
- E-7 Start without a message: one manager operation "start for Remote Control" that reuses the spawn path of a send (same argv builder, `--resume` because a conversation exists, same gates, same process cap accounting) and writes `initialize` and the Remote Control request, no user line. It refuses, and leaves the row at "Connects with your next message", when: no earlier conversation; no free slot (it never evicts); a terminal is live for the task; the task is an assistant's or a Codex task; the task view is not chat. Triggers: the Remote Control route when the user switches a chat on; the chat socket's attach when the setting is on. Never at server start, never for a task nobody opened.
- E-8 Code that needs the model or the command list before the first message reads them from the `initialize` answer, since `system/init` is missing until then. A process started this way counts as idle from its start for the 12 hour idle rule.
- E-9 Leftovers of unit 2: the helper `centre` in `client/e2e/flows/chat-remote.spec.ts` asserts a non-null box; the test at `ChatComposer.test.tsx:182` cleans its stub with `vi.stubGlobal` or `try/finally`; a browser test proves on the phone project that the message field is empty after a send.
- E-10 File size: `chat-session.ts` (300), `chat-remote.ts` (293), `chat-manager.ts` (292) are at the limit. New code goes into new files; none of the three grows.
- E-11 Every added or edited test carries its requirement tag (`@covers FR-01.86` on a literal `describe` or `it`; Playwright `{ tag: ["@FR-01.86"] }`).

## Spec Impact

MODIFY FR-01.86: AC86 changed, seven criteria added (AC104 to AC110).

## Out of Scope

- Load older messages and the step detail panel (unit 3b).
- Starting chat processes at server start, or for tasks nobody opened.
- Commands that persist settings (`/output-style`, `/autocompact`, `/model <name>`, `/fast`), `/rename`, `/list-agents`.
- File path links as chips in the chat (needs the file viewer context; not asked for).

## Affected Boundaries

- New HTTP read route for image bytes from a folder outside the repo (DO-NOT #10, #17, #33).
- The chat engine's spawn (Architecture rule 1, DO-NOT #5): a second trigger for the same spawn.
- Wire types: no new frame is planned; if one is needed, the server and client mirrors change together (DO-NOT #7).

## Confidence Calibration
- **Boundaries touched:** image read route; spawn trigger without a message; command allow list and refuse list; user text to link splitting.
- **Empirical probes run:** headless command probe (table in Background); start without a message with Remote Control (connected after 4.3 s, alive 60 s, turn afterwards normal, switch-off confirmed); link analysis in code (browser reproduction is the build's first step).
- **Test Completeness Ledger:** filled at finalization; every criterion and every refusal branch of E-1 and E-7 gets a test.
- **Confidence-pattern check:** to be completed after the build (depth: refusal branches of the image route and of the start; breadth: both colour variants, desktop and phone).
