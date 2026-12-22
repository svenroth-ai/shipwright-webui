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

## Revised after the four plan reviews (this section overrides everything above where they differ)

- R-1 **Start without a message only on an explicit act in that chat.** Three of the four reviews reject starting on page open (it resumes a session as a side effect, DO-NOT #5; the socket attaches on every reconnect, so End would have no effect; browsing would fill the limit). Triggers are exactly two: the user switches Remote Control on for that chat; or Remote Control is already wanted (setting or own choice), no process runs, a conversation exists, and the user chooses "Connect now" in the row. Both call the Remote Control route. The socket's attach never spawns; the comment in `useChatSocket.ts` ("never starts a process by itself") stays true. Assumption 2 and E-7's attach trigger are withdrawn. Saving the setting starts nothing.
- R-2 **Status after such a start.** `start()` sets `starting` and only `system/init` moves it on, which does not arrive without a message. After a spawn without a message the session goes to `idle` when the `initialize` answer arrives, with a 10 s fallback. Tests: status idle after the start; the chat counts as resting and can be stopped to make room by a later send; `set_mode` and `set_model` are accepted before the first message; switching the view to terminal does not ask the answer-open question; the composer shows Send, not Stop.
- R-3 **Mechanism.** `ensureProcess` gets an option `{ evict: false }` that refuses unless there is room without stopping anything, decided before the `starting` registration. The earlier conversation is checked before registering and again inside `start`. A refusal sends no error frame and no notice and calls `dropIfIdle`. Before adding the entry point, move lines out of `chat-manager.ts` into a helper so it stays under 300 lines; the builder names what moved.
- R-4 **The new operation writes nothing itself.** `launch()` already writes `initialize` and `remote.attach` sends the on request when the wish is effective. The route sets the wish first, then starts. Test: exactly one `initialize` line and exactly one `remote_control` line per spawn.
- R-5 **Idle rule.** Remote Control lines of the CLI do not refresh `lastActivity` (move the assignment in `onLine` below the `remote.handle` return). Test: bridge lines over time with no listener still end in the idle stop.
- R-6 **Races.** One in-flight start serves both a send and "connect now"; a send that arrives while the start is in flight is written once, after the start; a switch-off before the `initialize` answer means no on request is written, or an off request follows; a failed start frees its slot and a retry works. A chat that was started for Remote Control and is stopped to make room shows "Connects with your next message" again.
- R-7 **Image route, name and read.** Export one strict constant from `image-paste.ts`, built next to the line that builds the file name (`img-<13 digits>-<8 lower hex>.<png|jpg|gif|webp>`), and a test asserts that `savePastedImage` output matches it. The route joins the name to the pastes folder of the task's project and calls `imageInPastes`; it opens the file once and takes size (8 MiB cap) and magic bytes from that handle.
- R-8 **Image route, no membership check.** Withdrawn from E-1: the check coupled the route to what the server holds in memory and would refuse valid images after a restart and, with unit 3b, images of older messages. What holds instead, each alone: the strict name, the realpath folder guard for the task's own project, the sniff, the cap, one 404 for every refusal. Accepted and written into the decision record: a user who knows the name of an image pasted in another task of the same project can load it; the user is local and the names are not guessable (millisecond time plus 32 random bits).
- R-9 **Image route, guard.** An `<img>` request carries no `Origin`, and on a phone over plain http no `Sec-Fetch-Site` either, so the origin half of the chat guard would refuse it. The image GET keeps every other half of the chat guard (the setting, the locality and access checks that apply to `/api/chat/*`) and replaces the origin proof by: refuse when `Sec-Fetch-Site` is present and is not `same-origin` or `none`; answer with `Cross-Origin-Resource-Policy: same-origin`. Server tests: no `Sec-Fetch-Site` and no `Origin` is served; `cross-site` and `same-site` are refused. The decision record says why the origin proof does not apply to this read. A refused image is not retried in a loop.
- R-10 **Client.** A local object URL is used while it exists, otherwise the route. When the image fails to load the bubble says that the image is no longer kept (retention keeps the last 20 per project).
- R-11 **Links.** `COMPONENTS_FOR_CHAT` lives in `MarkdownText.tsx`; that file may grow by at most 3 lines (an import, `a: ChatLink`, the export of `MarkdownLink`). `ChatLink` lives in `client/src/components/external/chatMarkdown.tsx`: any address that is not `http`, `https` or `mailto` (relative and `#` included) renders as its text; otherwise it delegates to `MarkdownLink`. User text: pure-function tests for an address in brackets, balanced brackets inside an address, a query string, a fragment, and trailing `.`, `,`, `)`, `!`, `?`.
- R-12 **Refused command.** Inside `chat-clear-check.ts` behind the existing function, so the three call sites do not change and `chat-session.ts` does not grow. Aliases of the command come from the `initialize` answer. The new refusal code is added to the mirrored types on both sides (`chat-types.ts`, `chatWire.ts`) and to `chatRefusalText.ts`; the mirror test covers it.
- R-13 **Not measured, stated in the report:** whether the Claude app lists a resumed session before its first new turn and keeps it for longer than a minute. The operator checks it at the phone after the deploy; the build does not depend on it.

## Internal Plan Review (opus-plan-reviewer, revise)

Three premises contradicted by the code (status stays `starting` without a message; the attach trigger undoes End; an image request is refused behind the origin guard on a phone over http) and seven corrections (no eviction in the reused path, no double write, idle clock, name pattern not exported, where the chat's link component lives, the refusal's wire types, coverage gaps). All taken: R-1 to R-12.

## Internal Architecture Review (architecture-internal-reviewer, build smaller)

Build the image route, links and commands; for the start take the explicit act only; drop the membership check; prove the image route in a real browser on desktop and phone; say plainly when an image is no longer kept. All taken: R-1, R-8, R-9, R-10.

## Architecture Review

External, two models. GLM: approve; advises the explicit trigger only and keeping the membership check. OpenAI: revise; explicit trigger only with a Connect action, reuse the manager's admission rules. Reconciliation: explicit trigger taken (R-1). Membership: dropped against GLM's advice, for the reasons in R-8 (the internal reviewer showed it breaks the reload case and unit 3b); the residual exposure is recorded.

## External Plan Review (glm no verdict line, openai revise)

Taken: route for persisted images and object URL only while it exists (R-10); read size and bytes from one handle (R-7); one in-flight start, switch-off during start, slot freed on failure (R-6); link splitting tests (R-11); the phone check is named as unmeasured (R-13). Not taken: a cooldown for attach starts (no attach start exists any more); an unauthenticated-caller test (the app has no sign-in; the access checks of the chat guard stay on the route, R-9).

## Added by the operator during the build (22 December 2026)

- O-1 "On the board card I still have Resume and Launch although chat mode is on." The task header already shows Start and no Resume in chat view (`TaskDetailHeader/LaunchCTA.tsx`, `ResumeCTA.tsx`, FR-01.86.AC28 and AC31); the board card (`TaskCard.tsx`) was never taught. The card resolves the view the same way the header does (the setting, and a task switched to the terminal in its info panel stays a terminal task). In chat view: a never-started task offers Start with the header's behaviour (the server starts the chat and sends the start text; no terminal is built); no card offers Resume, the card itself opens the chat. Phase-task and master cards that launch through their own paths are checked too and reported. Terminal view is unchanged. Criterion added to `ac.json`.
- O-2 "On the iPad the buttons are still as large as before, and the model and the mode are very large too." Cause: `chat.css:189-200` raises every control to 44 px for `(pointer: coarse)`, which an iPad is; unit 2's smaller sizes apply with a mouse only. Fix: on touch the VISIBLE size of send, stop, plus and the two pills stays the mouse size (32 px, same font size); the 44 px touch target is kept by an invisible hit area (a pseudo-element that extends the control, vertically for the pills so neighbours do not overlap). FR-01.86.AC69 ("on touch every target is 44 px") stays true. The phone layout (`max-width: 640px`) follows the same rule. Tests: a browser test on a touch project reads the painted box (32 px) and proves a tap 5 px outside the painted box still triggers the control; the CSS class fence in vitest.
- O-3 "The model and the mode are shown only after the first message." Reproduce first on a touch project at tablet width with an empty chat: are the two pills painted, and what do they say. Known from code: before a process exists the model pill says "Default", because the name comes from the CLI's first answer. Fix for the name: the server remembers the default model the CLI reported in any chat since the server started (one value in memory, never written to a file, never a setting) and sends it in the chat's meta; the pill shows it with family and version before the first message, and "Default" when it is not yet known. If the reproduction shows the pills missing or the mode pill empty, that is a defect of its own: fix it and report what it was. A new meta field is mirrored on both sides.
- O-4 "Enter on the iPad does not send." Cause: `ChatComposer.tsx:95` never sends on a coarse pointer. New rule: Enter sends everywhere except on a phone-sized screen with a coarse pointer (`max-width: 640px` and `pointer: coarse`), where Enter inserts a line break as today; Shift and Enter insert a line break everywhere; never while the input method is composing; `enterKeyHint` follows the rule. Tests: unit tests for the four combinations, a browser test on a touch tablet project.
