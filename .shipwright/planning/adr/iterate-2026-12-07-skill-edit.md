# The operator edits an assistant's SKILL.md (FR-01.81)

Producer contract consumed: Leadwright f67d6d6 (PR 199), `skill show` and `skill write`, read from the code. Vendored `leadwright-cli-contract.json` and `preflight-input.schema.json` are byte copies of that commit (the second was already behind before this change); the state schema is unchanged. Vendored and minimum compatible revision are now f67d6d6.

## Decision
The existing editor dialog is split into `MarkdownEditorDialog` plus an `EditorSource` (load, save, surface, wording). The project-file editor is the rich-text source and behaves as before. The skill source uses a plain text area in the same dialog, with the same diff and save flow. One operator route proxies `skill write`; the Command Center writes no skill file.

## Why plain text
Measured on 7 December 2026 with the rich-text round trip: HTML comments and XML-like tags dropped, hard-wrapped lines joined, bracket and underscore text escaped, tilde fences and nested bullet markers rewritten; 5 of 29 local SKILL.md files came back byte-identical. A rich mode only for files that round-trip on load was rejected: identical on load is not identical after typing, and it means two surfaces.

## Byte rules
A text area normalises line endings, so `lib/rawTextFidelity.ts` sends the loaded text back unchanged when nothing changed, keeps each unchanged line's own ending, gives new lines the most common ending and keeps the byte order mark. Proven against the real CLI on the file bytes (LF, CRLF, byte order mark, mixed, no trailing newline).

## Judgement calls
- The save carries the loaded skill name; after a reassignment it is refused (409 `skill_changed`), because two files with equal content share a hash.
- Guard: the same as every other operator write (host allowlist, operator-route guard, content type, body cap, chart lead). A SKILL.md can change `allowed-tools` and `hooks`; the stricter rule used for `trust set` (browser fetch metadata required) was not applied, so saving works over plain http. Operator's call.
- Leadwright's refusal sentence reaches the browser only for the two header refusals; every other message can name host paths.
- Unknown outcome (timeout, lost answer): the file is read again and counts as saved only when it holds the sent text.

## Known limits
A shared skill is announced after the save (`skill show` does not report it). Leadwright keeps no previous copy of the file. No commit.

## Reviews
Plan (internal Opus, external GLM approve and GPT revise) and architecture (internal Opus, external GLM and GPT approve): see the iterate spec. Code reviews: see the review record of this run.

## External code review (GLM revise, GPT revise; OpenRouter)
| Finding | Disposition |
|---|---|
| Reassignment between the route's skill check and Leadwright's own lookup (high, GPT) | rejected-with-reason: `skill write` takes no skill name; it would need two byte-identical SKILL.md files and a reassignment within milliseconds. Recorded as a known limit; a Leadwright change would close it |
| A line changed in place in a mixed-ending file got the common ending (medium, GPT) | accepted-and-fixed, tested |
| Unknown outcome could count another skill or another byte form as saved (medium, GPT) | accepted-and-fixed: same skill and exact text |
| Draft hidden when a conflict reload fails (medium, GPT) | accepted-and-fixed, tested |
| Raising the minimum revision disables every operator route on an older Leadwright (medium, GLM) | rejected-with-reason: the revision is only named in the contract-version mismatch message; nothing gates on it |
| An unreadable state file read as "skill changed" (low, GLM) | accepted-and-fixed |
| Stale conflict snapshot (low, GLM); e2e overlap tolerance of 1px (low, GLM) | rejected-with-reason: a reload is only reachable right after the save that set the snapshot; the pixel is rounding |

## Spec, code and doubt review (Opus)
Spec reviewer: pass. Code reviewer: five low findings, all taken (wording of the unconfirmed save, one form of the copied draft, a comment on the unused rich instance, the worst-case body-cap test, temp cleanup in the e2e).

| Doubt | Disposition |
|---|---|
| A gateway's 502/504 after the write read as "Not saved" (medium) | accepted-and-fixed: a 5xx without the route's JSON is checked against the file |
| Draft lost on back navigation, a failed page refresh or a skill change under the dialog (medium) | accepted-and-fixed: the editor's source is made on open and kept; a copy of the unsaved draft sits in the tab's session storage and is offered back on the next open |
| "not valid UTF-8" blamed the operator's text (low) | accepted-and-fixed: the sentence names both causes |
| Reassignment in the gap before the CLI resolves the skill (low) | rejected-with-reason: see the external code review table |
