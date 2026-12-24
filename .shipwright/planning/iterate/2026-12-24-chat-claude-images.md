# Iterate: the chat shows the pictures Claude sends and reads

- **Run:** iterate-2026-12-24-chat-claude-images
- **Type:** feature · **Complexity:** medium · **Requirement:** FR-01.86
- **Ordered by:** the operator on 23 December 2026 ("when Claude puts pictures into the chat, the WebUI chat should render them") and confirmed on 24 December 2026 ("3. ja"): the chat may show a picture Claude sent that lies outside the project folder, limited to the exact files this conversation's own file-send steps name, pictures only, with the same size limit and type check as pasted pictures; pictures Claude only reads show in the step's detail.

## Why
Claude sends screenshots and diagrams to the user with its file-send tool (`SendUserFile`: `files` with absolute paths, `caption`, `status`, optional `display`). The phone app shows them; the WebUI chat shows only a step line. Measured on recent session logs (kinds only): about 9 of 10 sent files are PNG or JPEG, about 4 of 10 lie outside the project folder (a scratch folder). Pictures Claude reads arrive as base64 image blocks in tool results (PNG or JPEG, median 230 000, largest 680 000 characters) and are replaced by the text "[image]" today.

## Criteria
- ADD: Given Claude sent one or more pictures to the user with its file-send step, when the conversation shows that place, then each picture is shown in the conversation with the caption Claude gave, also after a reload and after a restart of the Command Center, and selecting a picture opens it large.
- ADD: Given a file Claude sent that is not a picture, is larger than the limit for pasted pictures, or is no longer there, when the conversation shows that place, then the file is shown as one line with its name and no picture, and nothing else in the conversation changes.
- ADD: Given a picture that a step of Claude returned (for example a screenshot it read), when the user opens that step's detail, then the picture is shown there; and when the Command Center no longer holds it, the detail says that a picture was here.
- ADD: Given a request for a picture that this conversation's own file-send steps did not name, or for a file that is not one of the four picture kinds the chat accepts for pasted pictures, when it reaches the Command Center, then it is answered exactly like a missing picture and no file content is given out.

## Design

### A. Pictures Claude sends (from disk, through an allowlist)
- **Wire.** A tool item whose name is `SendUserFile` gets `sent?: {{ key: string; name: string }}[]` and `caption?: string` (server and client mirror of the chat wire type). `name` is the file's base name, `key` an opaque token. The absolute path is NOT added to anything new; the item's `input` stays as it is today.
- **Allowlist.** New `server/src/chat/chat-sent-files.ts`: an in-memory registry per task, `key -> absolute path`. An entry is written wherever a `SendUserFile` tool item is BUILT: the live reducer, the rebuild of a conversation from the session log, and the older-pages route. `key` = the first 32 hex characters of SHA-256 over (session uuid, tool-use id, index), so the same call gives the same key before and after a restart. Bounded: at most 500 entries per task and 5000 in total, oldest dropped; a task's entries are dropped when the task is deleted. The registry is derived state: after a restart it is filled again by the rebuild that precedes every client request.
- **Route.** `GET /api/chat/:taskId/sent/:key` in new `server/src/chat/chat-sent-route.ts`, mounted beside the image route and under the same guard (`imageReadVerdict`: no Origin on an `<img>` request, a present `Sec-Fetch-Site` must be same-origin or none). Order of checks, each alone sufficient to refuse: key shape (32 hex) -> task exists -> key is in THIS task's registry -> the registered path is absolute -> `realpath` -> open ONE handle read-only and non-blocking -> `isFile()` and size at most `MAX_IMAGE_BYTES` (the pasted-picture limit, 8 MB) -> magic bytes via `sniffImageKind` (PNG, JPEG, WebP, GIF; SVG is never served). Every refusal is `404` without a body. The answer's type comes from the magic bytes; headers as the image route (`nosniff`, `Content-Disposition: inline`, `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: private, max-age=3600`).
- **No path from the client.** The client sends a key only. There is no folder guard, by the operator's decision: the file may lie anywhere. What bounds it instead: the path was named by this conversation's own `SendUserFile` call, the content must be a picture by its bytes, and the size limit.
- **Client.** New `client/src/components/chat/ChatSentFiles.tsx`: below the place of the step in the conversation, a row of pictures (same look as a user message's pictures, left-aligned, not a bubble) with the caption under it in muted text. A picture that fails to load (404) becomes one muted line with the file's name. Selecting a picture opens the existing `ChatImageViewer`. The sent pictures are shown in the conversation itself, outside the collapsed activity line, because they are what Claude wants the user to see.

### B. Pictures a step returned (from memory, bounded)
- **Parse.** `resultText` (both copies: `chat-protocol.ts` and `chat-history.ts`) keeps writing "[image]" into the text. In addition the image blocks of a tool result (`type: "image"`, `source.type: "base64"`, `media_type` PNG/JPEG/WebP/GIF) are handed to a new `server/src/chat/chat-result-images.ts`.
- **Store.** In-memory, per server: `key -> {{ taskId, mediaType, base64 }}`, key = first 32 hex of SHA-256 over (session uuid, tool-use id, block index). Bounded by total characters (24 000 000) and count (200), least recently used dropped; one block larger than 12 000 000 characters is not kept. Nothing is written to disk and nothing is read from disk.
- **Wire.** The tool item gets `resultImages?: string[]` (keys).
- **Route.** `GET /api/chat/:taskId/result-image/:key` in the same route file and under the same guard: key shape -> task -> the entry exists AND belongs to this task -> decode -> magic bytes must match one of the four kinds (the declared media type is not trusted) -> answer with the same headers. Otherwise `404`.
- **Client.** `StepDetail.tsx` shows the pictures of the selected step above its text result; a 404 shows the muted line "A picture was here." The collapsed step line is unchanged.

### Shared
- `server/src/chat/chat-image-serve.ts`: the one function that answers picture bytes with the fixed headers, used by the existing image route and both new ones (the existing route's behaviour and tests stay unchanged).
- Files stay under 300 lines; `chat-reducer.ts`, `chat-history.ts`, `chat-session.ts` and `chat-manager.ts` are near that limit, so the new logic lives in the new modules and those files gain calls only.

## Affected boundaries
- New HTTP read surface: two GET routes that give out picture bytes. One reads a file OUTSIDE the project folder (by decision). Architecture rules touched: path handling is `realpath` on the registered path and a one-handle read (rule 10's `path.relative` guard does not apply because there is deliberately no folder; this is stated in the route's header and in the decision record). DO-NOT #1 holds (Claude's session logs are read only).
- The chat wire type gains three optional fields (server type and its client mirror; the mirror test guards drift).

## Mini-plan
1. `chat-image-serve.ts` extracted from the existing route (no behaviour change; its tests stay green).
2. Registry + route + tests for A (unit tests with real temp files: picture, non-picture, too large, missing, directory, symlink to a non-picture, key of another task, unknown key, wrong `Sec-Fetch-Site`).
3. Store + route + tests for B.
4. Reducer, history and older-pages hooks; wire type and mirror.
5. Client components + unit tests.
6. Fake Claude fixture: a `sendfile` word that plays a `SendUserFile` call naming a picture outside the project folder and a non-picture, and a `readimage` word whose tool result carries an image block. Browser test: the sent picture shows in the conversation, opens large, survives a reload; the non-picture shows as a name line; the read picture shows in the step's detail; on chromium, mobile-chromium and tablet-touch.

**Alternative considered:** send the picture bytes inside the chat's WebSocket frames (no route, no registry). Rejected: a conversation with thirty screenshots would hold 20 MB or more in every tab and in the server's item list, which is the memory problem the phone had on 23 December 2026.
**Alternative considered:** read a returned picture again from the file Claude read. Rejected: it would give out files outside the project folder that the operator's decision does not cover, and the file may have changed since.

## Out of scope
- Pictures in user messages that came from another device (image blocks in a user line): noted as a follow-up; the store of part B can carry them.
- Sent files that are not pictures (PDF, HTML, Markdown): shown as a name line only, not opened.
- The `display` hint of `SendUserFile`.

## Tests
See the mini-plan, steps 2, 3, 5 and 6. Every new test carries `@covers FR-01.86`.

## Confidence Calibration
- **Boundaries touched:** to fill after the build.
- **Empirical probes run:** to fill after the build (a real `SendUserFile` line and a real image tool result from a session log, shapes only, against the parser).
- **Test Completeness Ledger:** to fill after the build.
- **Confidence-pattern check:** to fill after the build.
