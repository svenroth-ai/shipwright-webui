# Mini-plan: edit an assistant's SKILL.md

Run ID: iterate-2026-12-07-skill-edit

## Contract consumed
Leadwright f67d6d6 (PR 199), ADR `iterate-2026-12-06-skill-write.md` and `daemon/leadwright-cli-skill-write.ts`:
`skill show <id>` -> `{skill, skillMdPath, text, hash}`; `skill write <id> --if-match <hash> --stdin` with
`{operatorSecret, text}` -> `{previousHash, hash, changed, warnings[], check}`; conflict carries `current {hash, text}`;
`failed` + `applied: true` = written, audit failed; the CLI keeps the file's BOM and uniform line-ending style.

## Files
Server
- edit `vendor/leadwright/leadwright-cli-contract.json` (+ `preflight-input.schema.json`, already behind) from f67d6d6;
  `types/leadwright-vendor-revision.ts` (vendored and minimum revision f67d6d6).
- edit `routes/org-assistant.ts`, `types/org-assistant.ts`: the skill read also answers `hash` (null for an older
  Leadwright); `skillMdPath` is still never forwarded.
- new `routes/org-skill-write.ts` + `types/org-skill-write.ts`: `POST /api/org/leads/:leadId/skill/write {hash, text}`
  behind host allowlist, operator-route guard, org write guard, body cap, chart-lead gate; runs
  `runLeadwrightOperatorCli` with a 180 s deadline; projects the reply (a drifted `check` never fails a done write);
  mounted in `external-routes-wiring.ts` on the start router.

Client
- new `SmartViewer/MarkdownEditorDialog.tsx`: today's modal body, driven by an `EditorSource`
  (`title, mode: rich|raw, load, save, describeError, note`). `MarkdownEditorModal.tsx` keeps its props and becomes the
  project-file source over it (existing tests unchanged).
- new `SmartViewer/RawTextSurface.tsx` (textarea) and `lib/rawTextFidelity.ts` (what the textarea shows, and the exact
  bytes to send back: BOM and each unchanged line's own ending kept).
- new `lib/skillMdApi.ts` (source adapter, error sentences), `org/assistant/AssistantSkillMd.tsx` (action, editor,
  result panel, learnings aside); edit `AssistantJob.tsx`.

## Work breakdown (tests first)
1. `rawTextFidelity` with real-shaped fixtures (frontmatter, tables, fences, comments, XML-like tags, nested lists,
   trailing newlines, CRLF, mixed endings, BOM).
2. Dialog seam + raw surface; existing editor tests stay green.
3. Server route + read hash; route tests with a scripted CLI; one suite against the real CLI in a temp world
   (round trip of the fixtures is a no-op on disk).
4. Skill source, result panel, learnings aside; component tests.
5. Playwright spec (mocked API, plus a real-CLI case when a Leadwright checkout is configured).

## Conflict and draft
A 412 keeps the draft on screen. "Load the current file" replaces the text with the current one and keeps the draft in
the dialog: Copy my draft / Put my draft back. With unsaved changes, Escape and a click outside do not close the dialog.

## Test strategy
Vitest (client, server), Playwright through the isolated stack.

## Alternative approach (rejected)
Rich-text editing with a per-file fallback to plain text when the load round trip differs: a file that is identical on
load can still be altered once the operator types a tag or a comment, and the operator would get two different editors
for the same job. Plain text for every SKILL.md is one behaviour that cannot rewrite anything.
