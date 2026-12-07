# Iterate Spec: the operator edits an assistant's SKILL.md

- **Run ID:** iterate-2026-12-07-skill-edit
- **Type:** feature
- **Complexity:** medium
- **Status:** implemented

## Goal
The operator edits the SKILL.md of an assistant's skill from the assistant page, in the existing markdown editor dialog,
and saves it through Leadwright's `skill write`. The file's bytes survive unless the operator changed them.

## Acceptance Criteria
- [x] AC1 Opening the editor on the assistant page shows the whole SKILL.md as plain text (header included); saving
      without a change is not possible, and sending back the loaded text changes no byte.
- [x] AC2 A save writes through Leadwright with the operator secret, only after the operator reviewed the diff; the
      Command Center writes no skill file itself.
- [x] AC3 After a save the page shows Leadwright's warnings (permission keys changed, skill shared), the skill-check
      result or why it did not run, and that nothing was committed.
- [x] AC4 A file that changed since it was opened is not overwritten; the operator can load the current text and still
      copy or restore their draft.
- [x] AC5 Leadwright's refusals read as plain sentences, including an invalid header (with the line) and a write that
      landed although its audit entry failed.
- [x] AC6 Next to the editor the assistant's not-yet-folded learning lines are listed read-only with Copy.

**Pre-build AC record (Step 2a):** frozen in `ac-record.jsonl`.

## Spec Impact
- **Classification:** add
- **ADD** (new FR appended): FR-01.81 — The operator edits an assistant's skill instructions
- **MODIFY:** none
- **REMOVE:** none

## Out of Scope
- No new learning features (no fold, edit or remove from the editor).
- No git commit of the skill, no undo, no editing of reference files or scripts of a skill.
- No change to the project-file markdown editor's behaviour.

## Design Notes
- New action "Edit SKILL.md" in the assistant page's job card, beside the skill link; the link keeps opening the
  read-only viewer and the existing Edit button keeps changing which skill the assistant uses.
- The editor is the existing dialog (header, banners, diff view, footer) fed by a source adapter. The skill source uses
  a plain-text surface: measured on 7 December 2026, the rich-text round trip altered HTML comments, XML-like tags,
  hard-wrapped lines, bracket text, tilde fences and nested bullet markers, and left only 5 of 29 local SKILL.md files
  byte-identical.
- Learning lines sit beside the text surface (stacked below on a phone).

## Affected Boundaries
| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| Leadwright `skill show` / `skill write` reply | `server/src/routes/org-skill-write.ts`, `org-assistant.ts` | JSON (CLI contract v2) |
| `org-skill-write.ts` | `client/src/lib/skillMdApi.ts` | JSON |
| client text surface | SKILL.md on disk via Leadwright | UTF-8 text; line endings and BOM preserved |

## Confidence Calibration
- **Boundaries touched:** CLI reply JSON, route JSON, the SKILL.md bytes.
- **Empirical probes run:** rich-text round trip over 29 local files (led to plain text); real CLI read and write on the
  file bytes in a temp folder (LF, CRLF, byte order mark, mixed, no trailing newline); the same through a real browser;
  a screenshot showed font ligatures hiding characters, fixed.
- **Test Completeness Ledger:** below.
- **Confidence-pattern check:** the review rounds each found a real gap after the tests were green (mixed endings,
  draft loss, gateway errors), so each is now pinned by a test; the real-CLI cases are skipped in CI.

## Test Completeness Ledger
| Behaviour | Evidence |
|---|---|
| Plain text, no save without a change | `AssistantSkillMd.test.tsx`, `assistant-skill-md.spec.ts` |
| Unchanged lines keep their bytes | `rawTextFidelity.test.ts`, `org-skill-write.leadwright.test.ts` |
| Save through Leadwright, secret on stdin, guards | `org-skill-write.test.ts` |
| Warnings, check result, not committed | `AssistantSkillMd.test.tsx` |
| Refusals as sentences, unknown outcome | `AssistantSkillMd.test.tsx`, `org-skill-write.test.ts` |
| Conflict keeps the draft; draft survives unmount | `AssistantSkillMd.test.tsx`, `assistant-skill-md.spec.ts` |
| Learnings beside the editor | `AssistantSkillMd.test.tsx`, `assistant-skill-md.spec.ts` |
| Client and server view types agree | `org-skill-write-schema-sync.test.ts` |

## Verification (medium+)
- **Surface:** web
- **Runner command:** Playwright `e2e/flows/assistant-skill-md.spec.ts` through the isolated stack.
- **Evidence path:** `client/e2e-results.json`

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes (opus). **Severity:** medium.
- **Summary:** follows the repo's patterns; the line number of a refused header and the body cap had to be stated, as did
  the unknown-outcome path and the diff baseline after a restore.
- **Findings:** (1) high, the CLI message with the line was dropped: forwarded for the two header refusals only, tested.
  (2) medium, permission-widening writes and Fetch Metadata: kept the guard every other operator write uses (same-origin
  browser request from a trusted origin, audited); left to the operator as a judgement call. (3) medium, body cap:
  800 KiB, tested with a 128 KiB file. (4) medium, unknown outcome and repeated save: the file is read again and
  counts as saved only when it holds the sent text. (5) medium, diff baseline after restore: the current file, tested.
  (6) low, hash shape and stdin: validated, `{ text }` built explicitly. (7) low, two layers of line-ending handling:
  kept; proven byte for byte against the real CLI. (8) low, diff and no-change use one display form. (9) low, phone
  autocorrect off. (10) low, older Leadwright: a sentence on open; reload prompt added. (11) low, preflight schema
  refresh: named in the ADR.
- **Known limitations:** a shared skill is announced after the save, because `skill show` does not report it.
- **Status:** addressed.

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes (opus). **Severity:** medium. **Verdict:** build option A.
- **Findings:** CRLF and byte order mark must survive a plain-text surface (done, tested); the hash must pass through
  unchanged and no client path may be used (done); "skill shared" before the save (not possible, see above); keep the
  adapter small (done); the learnings panel is the item to drop if scope had to shrink (kept, requested).
- **Status:** addressed.

## External Plan Review
- **Ran:** yes, OpenRouter, GLM approve, GPT revise.
- **Accepted:** bind the save to the loaded skill name (409 `skill_changed`); real-CLI byte tests on edits; unknown
  outcome handling; close guard only for the plain-text surface; draft kept in state; learnings failure isolated.
- **Not taken:** disabling the action before the file is read (the page does not know the hash then).

## Architecture Review
- **Ran:** yes, OpenRouter `--mode architecture`. GLM approve, GPT approve; both choose option A (same dialog, plain
  text). GLM, low: never add a rich-text mode for skill files without a demonstrated need.
- **Reconciliation:** no conflict with the internal verdict.
