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

## Design (revised after the reviews; the operator chose the copy on 24 December 2026)

**One mechanism for both kinds: a picture the chat may show is a FILE in the task's own picture folder.** Nothing is read from an arbitrary place on request, nothing is held in memory, and a restart needs no rebuild of any list.

### The picture folder
- `<central data folder of the task's project>/chat-pictures/<taskId>/`, resolved ONLY through `core/project-data-dir.ts` and ALWAYS the central folder outside the repository, also for a project with `shared === true` (pictures must never land in a repository). A task without a project uses the same fallback the paste folder uses, minus any in-repo case; if no central folder can be resolved, nothing is stored and the name line shows. New dependency `picturesDir(task)` beside `pastesDir`.
- File name `<key>.<ext>`: `key` = first 32 hex of SHA-256 over `JSON.stringify([kind, sessionUuid, toolUseId, index])` with kind `"sent"` or `"result"`; `ext` from the magic bytes (png, jpg, webp, gif). An empty tool-use id stores nothing. The same call gives the same name live and after a rebuild, so a stored picture is found again by name alone.
- Limits: 8 MB per picture (`MAX_IMAGE_BYTES`), 200 MB per task; when a new picture would pass the task limit, the oldest files of that task are removed first. Written as temp file + rename inside the folder. The folder is removed when the task is DELETED (the delete handler in `external/tasks/lifecycle.ts`, next to the existing privacy wipe), not when it is closed.
- New module `server/src/chat/chat-pictures.ts` owns all of it: `storeSentFile`, `storeResultImage`, `has`, `removeTask`, the name pattern, the limits. Serialised per task (one small queue) so two writers cannot race the limit.

### A. Pictures Claude sends
- **Admitted only after success.** A `SendUserFile` call (exact tool name) yields pictures only when ITS tool result arrived and is not an error: live in the reducer's `onUserReplay`, in history in `Builder.result`. A call that was denied, failed, was cut off or whose result lies outside the loaded window yields none.
- **Paths come from the RAW input** of that call (`files`: array of strings; at most 20 per call; anything else is ignored), never from `item.input` after it was clipped or stubbed.
- **The one read of the original** (`storeSentFile`), in this order, each alone enough to refuse: string check BEFORE any file system call (no NUL byte; on Windows exactly drive letter + `:` + separator and no further `:`, which refuses UNC, `\\?\`, `\\.\` device and pipe forms with either slash, and alternate data streams; elsewhere an absolute path) -> `realpath` -> the same string check on the result -> open ONE handle read-only -> `isFile()` and size within the limit on the handle -> read -> magic bytes -> write the copy. A refused or failed file is simply not a picture.
- **Wire.** The tool item gains `sent?: { name: string; file?: string }[]` (base name, at most 200 characters; `file` = stored file name, absent when there is no picture) and `caption?: string` (at most 2000 characters). No absolute path is added. `measure()` in `chat-budget.ts` counts the new fields.
- **Live order.** The result patch goes out as today; the copy runs after it; when it settles, a second patch sets `sent` (with or without `file`). The client shows nothing for the call until `sent` exists.
- **History.** `mapHistory` stays PURE: it returns, beside the items, the list of successful send calls (item id, tool-use id, raw paths, caption) and of result image blocks, only for items that survive the cap. Exactly two callers act on it, BEFORE they hand items on: the seeder (`chat-history-retry.ts`, before `session.seed`) and the older-pages route (before its answer). For each file: a stored copy with that key exists -> use it; else try the copy now (at most 40 new copies per rebuild); else name only. `turnFinished` and `cutNow` ignore the lists.
- **Stated consequence.** For a send that happened before this feature, in a terminal session, or while the Command Center was down, the copy is made at the first rebuild and shows the file as it is THEN, or the name line if it is gone.

### B. Pictures a step returned
- The parser hands the image blocks of a tool result on (`type: "image"`, `source.type: "base64"`) instead of dropping them; the text keeps "[image]". One shared extraction function for the live parser and the history mapper.
- `storeResultImage` decodes, checks the size limit and the magic bytes (the declared media type is not trusted) and writes `<key>.<ext>`. Live after the result patch, in history through the same two callers. The tool item gains `resultPictures?: (string | null)[]`, one entry per image block in order, `null` when it could not be stored.
- Client: `StepDetail.tsx` shows the pictures above the text result; a `null` entry or a failed load shows the muted line "A picture was here."

### Route and guard
- ONE route: `GET /api/chat/:taskId/picture/:file`, `file` must match `^[0-9a-f]{32}\.(png|jpg|webp|gif)$`. Task exists -> `realPathGuard(picturesDir, file)` (rule 10, the same guard as the paste route) -> one handle -> `isFile`, size, magic bytes -> bytes with the existing fixed headers. Every refusal: `404`, no body, `Cache-Control: no-store`.
- The existing serving code moves into `server/src/chat/chat-image-serve.ts` and is used by both routes; the paste route's behaviour and tests stay unchanged.
- `chat-guard.ts` / `isImageRead`: the no-Origin branch is widened to exactly this second GET shape, pattern included. Tested through the real `createChatGuard`: no Origin and no `Sec-Fetch-Site` passes, cross-site and same-site are refused, chat setting off is refused, POST and near-miss paths stay under the operator guard.

### Client
- The sent pictures are a feed row OF THEIR OWN (`chatGroups.ts` `buildFeed`: after pushing the send step into its activity group, close the group and push a row `sent:<item id>`), so they stay visible while the next step runs and keep their place; rendered through `ChatRow` in the feed and in older pages by new `ChatSentFiles.tsx`: thumbnails like a user message's pictures (left-aligned, no bubble, fixed box, `loading="lazy"`, `decoding="async"`), at most 8 shown and a "+N" line, caption in muted text under them, a file without picture or a failed load as one muted line with its name. A thumbnail opens `ChatImageViewer`.

### Limits of what is protected (goes into the decision record)
A Claude that was talked into sending can make the operator's own browser show any local picture file it names, once, as it is at that moment; magic bytes prove only the start of a file; a link is followed (the resolved path is checked again). No network, device or pipe path is ever opened. A second task cannot get a picture: the folder is per task.

### Files
- Keep `chat-session.ts` (299 lines) and `chat-manager.ts` (296) untouched; wiring goes through `chat-manager-entry.ts`, the reducer gets a small sink object. Every file stays under 300 lines.

## Mini-plan
1. `chat-image-serve.ts` extracted (no behaviour change).
2. `chat-pictures.ts` + unit tests with real temp files: picture, non-picture, too large, missing, directory, link to a picture (stored), link to a non-picture (refused), UNC / device / pipe / stream path refused with the file system functions never called, task limit removes the oldest, same key twice does not double, `removeTask`.
3. Route + guard + tests (name of another task's picture is 404; near-miss names; guard cases above; refusal headers).
4. Parser: shared image-block extraction; reducer sink (success only: denied call, failed call, call without result give nothing); `mapHistory` returns the lists and stays pure; seeder and older route act on them; a new manager over the same session log finds the stored picture again (restart half of criterion 1); wire type and client mirror; `measure()`.
5. Client: feed row, `ChatSentFiles`, `StepDetail`, unit tests (row order, visible while a following step runs, older page, "+N", name line, "A picture was here.").
6. Fake Claude: a word that plays a successful `SendUserFile` naming a picture OUTSIDE the project folder plus a non-picture, followed by a slow step; a word whose tool result carries an image block; a denied send. Browser test on chromium, mobile-chromium, tablet-touch: picture shows while the next step runs, opens large, survives a reload; non-picture is a name line; returned picture shows in the step's detail; pictures far above the view are not requested on open.
7. Task delete removes the folder (test in the lifecycle tests).

**Alternative considered:** read the original in place on every request through an in-memory list of allowed paths (the first plan). Not taken: the operator chose the copy after the external architecture review rejected the standing read surface for arbitrary paths; the copy also keeps the picture as it was and needs no list to rebuild.
**Alternative considered:** picture bytes inside the chat's live connection. Not taken: dozens of pictures would sit in every tab's memory, the phone memory problem of 23 December 2026.

## Architecture Review
- **External, two models, over the brief.** openai: approve (read in place). glm: REJECT, simpler alternative: copy the sent picture and serve it through existing machinery, so no route reads arbitrary absolute paths and no decision record exempts a route from the folder guard.
- **Internal (fresh context):** revise; read in place with conditions; named the paste folder's keep-newest-20 rule as the reason a copy must not go THERE.
- **Reconciliation.** The run stopped and asked the operator, who chose the copy ("1. ja", 24 December 2026) in the form: own folder in the Command Center's data folder per task, 8 MB per picture, 200 MB per task, removed with the task. That answers the reject (no arbitrary-path read on request, rule 10 holds for the route) and the internal objection (not the paste folder). Judgement call by the author, reported to the operator: returned pictures are stored the same way instead of a memory store, so there is one mechanism and they survive a restart; their bytes already lie in the session log on the same disk.

## Internal Plan Review
- Ran: yes (opus plan reviewer). Verdict revise, 4 high, 6 medium, 3 low. All integrated above: admission only after success; network/device paths refused before any file system call; guard matcher widened and tested; feed row of its own; pure mapper with two committing callers; raw input, caps, `measure()`; unambiguous key; delete hook in the delete handler; lazy thumbnails; refusal answers `no-store`; restart test. Made moot by the copy: eviction of an allowlist, memory store shares. Not taken: signed token (no list exists any more).
- External plan review (glm, openai): revise; same themes (eviction, success semantics, cache lifetime, restart test, shared extraction); all integrated or moot. Task access: the chat routes have no per-user authorisation by design (single operator, network boundary); unchanged here.

## After the code review (pin 25e2c53d1, verdict reject; binding)
1. **Deleting a project removes the picture folders of its tasks.** The cascade that deletes a project's tasks (`core/cascade-delete-project-tasks.ts`, wired in `index.ts`) removes each doomed task's picture folder, best effort. The project is deleted BEFORE the cascade runs, so the folder must be resolved before that or built from the project id through `centralDataDir`; a call that resolves to nothing is a defect. Test: project delete leaves no `chat-pictures/<taskId>` folder.
2. **History never evicts.** A copy made while rebuilding the earlier conversation or an older page is stored only when it fits under the task limit; it removes nothing. Only a LIVE copy may remove the oldest files. After the copy loop the already-stored slots are checked again, so no item names a file that is gone. Test: folder at the limit, older page with a missing old picture, the newest stored picture survives and the old one shows as a name line.
3. **Tests that prove their titles:** the folder is gone directly after `removeTask` behind a write under way; a task deleted while a write waits in the queue stores nothing (the re-check inside the queue is reached); a tiny time budget returns name lines and the next rebuild finds the stored copy.
4. **A failed load is forgotten when the chat becomes ready again after a reconnect**, so a picture that failed while the server restarted is asked for once more.
5. **Each picture button has its own accessible name:** "Open image <file name>" for sent pictures, "Returned picture <n>" for returned ones.
6. **Windows device names are refused by the string check:** any path segment whose base name (before the first dot, trailing dots and spaces removed, any letter case) is CON, PRN, AUX, NUL, COM1-9 or LPT1-9; both test lists contain them.
7. Cheap: resolve the task's folder once per `resolvePictures` call instead of per picture.
Wording for the decision record: no network path is ever READ; a local link that leads to a share is resolved once before the second check refuses it.

## After the adversarial review and the external code review (pin aafb86a5d; binding)
1. **The picture folder no longer depends on the project: `<central data root>/chat-pictures/<taskId>/`** (the root that holds `projects/`, resolved through `core/project-data-dir.ts`; add a small exported function there if none exists). Reason (verified by the adversarial reviewer): "Move to project" changes a task's `projectId` in every state and nothing moved the folder, so the pictures vanished from the chat, were copied again from a possibly changed original, and the old copies survived the task delete. The same change closes the case of a task that is tied to a project only through its folder. This supersedes "central data folder of the task's project" in the design above. Consequences: `picturesDir(task)` needs only a valid task id; the project-delete cascade removes `chat-pictures/<taskId>` for each doomed task by id (no special path building); tests: move a task to another project, the stored picture is still served and a later task delete leaves nothing; a task without a project stores and serves; project delete and task delete leave nothing.
2. **A folder that cannot be resolved still gives the fallback:** when `picturesDir` throws or returns nothing, the patches are built anyway (name lines, `null` entries). Test.
3. **Nothing is removed before the new picture is safely on disk:** write the temp file first, then make room, then rename; when there is no room (history) or the write fails, the temp file goes and no stored picture was touched. Test with a failing write.
4. **Look before reading:** on the one handle read the first bytes, check the magic bytes, and only then read the rest. A non-picture of 8 MB is no longer read in full. Test (bytes read for a non-picture).
5. **The first open waits at most 1 s for copies** (the seeder passes that budget; the older route keeps sharing its own deadline). What misses it shows as a name line and is tried at the next rebuild.
6. **Tests:** a returned picture in an open step detail is asked for again after a reconnect; a live send call whose input is larger than 64 KiB still yields its pictures (the assistant line carries the full input); the history-limit test fills the folder with several pictures of valid size and shows the newest one is still SERVED by the route.
**Accepted, stated in the decision record:** failed copies are not remembered (tried again per rebuild, bounded by 40 and the time budget); a live copy from a drive that hangs can hold one file-system worker until the system gives up; there is no overall disk limit across tasks and a closed task keeps its pictures until it is deleted; leftover temp files are removed by the next live copy; one of the two project-delete tests is a source-text tripwire.

## Final review round (pin 09cc4006e): spec PASS, code pass, adversarial pass
All earlier findings are resolved or accepted. Four low points remain, accepted here and in the decision record, no code change:
- A live copy at the task limit removes the oldest pictures before the final rename; if that rename itself fails, those are gone and the new one is not stored (needs a full folder and a failing rename inside the server's own folder at the same moment).
- At the task limit a rebuild writes and removes a temp file for each missing picture that cannot fit (wasted disk work, bounded by 40 copies and the time budget).
- Two servers that share one data root are not serialised against each other for the same task: one may sweep the other's unfinished temp file, whose picture then stays a name line until the next rebuild. No wrong picture can be served.
- A task delete whose save fails leaves the picture folder, as it leaves scrollback and snapshot today (existing pattern, to be fixed for all three together).
- With 40 or more permanently failing newer entries in one section, an older missing but valid picture of that section stays a name line.
External code review (two models): glm approve, openai revise; its points were integrated in the previous round (fallback when the folder cannot be resolved, write before evict, tests) or shown not to apply (the live path reads the full input from the assistant line; pinned by a test).

## Out of scope
- Pictures in user messages that came from another device (image blocks in a user line): noted as a follow-up; the store of part B can carry them.
- Sent files that are not pictures (PDF, HTML, Markdown): shown as a name line only, not opened.
- A `display` of stored pictures in the terminal view or the Mission tab.
- The `display` hint of `SendUserFile`.

## Tests
See the mini-plan, steps 2, 3, 5 and 6. Every new test carries `@covers FR-01.86`.

## Confidence Calibration
- **Boundaries touched:** one new HTTP read route (`GET /api/chat/:taskId/picture/:file`) and the widened no-Origin exemption of the chat guard; one new write surface outside any repository (`<central data root>/chat-pictures/<taskId>/`); one read of files Claude named, anywhere on the local machine; the chat wire type (three optional fields, server type and client mirror); the task DELETE handler and the project-delete cascade; the parsers of Claude Code's output and of its session log (read only).
- **Empirical probes run:** (1) shapes in six recent real session logs, counts only: 30 of 30 file-send calls carry `files` as a list of absolute path strings and a string caption, all in the main conversation; 368 image blocks in tool results, all `source.type = base64` with media type PNG or JPEG. The parser reads exactly these shapes. (2) Each guard was broken on purpose by the builder and its test seen to fail (admission, path check, one handle, guard exemption, central folder, seeder commit, older-route commit, copy cap, limit, queue, delete hook, lazy loading). (3) Full suite in WSL at the final code: server 776 files passed and 5 skipped, client 865 passed.
- **Test Completeness Ledger:** see `.shipwright/runs/iterate-2026-12-24-chat-claude-images/ledger.json` (every behaviour tested; none untestable).
- **Confidence-pattern check:** depth: three review rounds each found less (reject with 2 medium, then 1 medium from the adversarial pass, then low only); the remaining points are named above as accepted. Breadth: live path, rebuild after restart, older pages, project move, task and project delete, phone, tablet and desktop are each covered by a test. Not covered by any automated test: a real Windows share or a hanging mapped drive (string checks are tested with the file system mocked), and a real phone.
