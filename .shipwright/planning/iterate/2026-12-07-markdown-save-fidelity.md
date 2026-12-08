# Iterate Spec: markdown-save-fidelity

- **Run ID:** iterate-2026-12-07-markdown-save-fidelity
- **Type:** bug
- **Complexity:** medium
- **Status:** implemented

## Goal

Saving a markdown file from the rich-text editor must not rewrite parts the user did not
change. Today only tables are protected (`restoreUntouchedTables`): hard-wrapped lines are
joined, bracket and underscore text is escaped, tilde fences and bullet markers are
rewritten, and some HTML comments and XML-like tags are dropped.

## Root cause

The editor writes the WHOLE document through its own serializer. The Markdown to editor to
Markdown round trip is a normalisation, not an identity, so every block comes back in the
serializer's house style whether or not the user touched it.

## Acceptance Criteria

- [x] Pressing "Review changes" without editing shows no difference and Save stays disabled,
  for files with hard-wrapped lines, tilde fences, `*` bullets, bracket and underscore text,
  inline HTML comments and XML-like tags.
- [x] After editing one paragraph, the saved file differs from the original only inside that
  paragraph; every other line is byte-identical (LF, CRLF and mixed line endings).
- [x] After editing, adding or removing one list item, the other items of that list keep
  their original bytes; a sequentially numbered item that moves gets only its new number.
- [x] The saved file loads into the editor as the same document the user saw. When the
  preserved version would not, the editor's own output is offered (today's behaviour) and
  the pre-save diff shows it.

**Pre-build AC record (Step 2a):** one `add` on FR-01.35, frozen in `ac-record.jsonl`.

## Spec Impact

- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.35 (untouched parts of a file are saved unchanged)
- **REMOVE:** none

## Out of Scope

- The plain-text SKILL.md editor (it already keeps bytes).
- Teaching the editor new constructs (footnotes, nested raw HTML). A block the user DOES
  change is still written in the editor's style.
- Finer units than a top-level block, list item or table row: a change inside a nested
  sub-list or a blockquote rewrites that whole top-level item or quote in the editor's style.
- Hidden lines INSIDE a block the user changes (a reference-style comment or an HTML comment
  inside an edited list item or quote): the editor cannot see them, so they are not in the new
  text. The pre-save diff shows the removal. Hidden lines between blocks are always kept.
- Layout of any editor component. `MarkdownEditorModal.tsx` is not touched (mobile-app
  unit 4 owns it next).

## Design Notes

No visual change. The only observable difference is a smaller pre-save diff.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| `client/src/lib/markdownBlockPreserve.ts` | the editor's own Markdown parser on next open; every other reader of the project file | Markdown |

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** Approach right; the re-parse gate cannot see content the editor does not show.
- **Findings:**
  - completeness/high, hidden content can be lost or duplicated past the gate: fixed (per-line emission count, fallback)
  - architecture/high, `composeMarkdownEnvelope` rewrites line endings: fixed (merged output bypasses it)
  - completeness/high, look-alike blocks pair wrongly: fixed (not restored when their count changes)
  - completeness/medium, gap ownership undefined: fixed (one emission path per gap; rescue only for unused gaps)
  - architecture/medium, isolated normalisation misses context: fixed (link definitions appended, ordinals ignored)
  - completeness/medium, renumbering breaks continuation or constant `1.` style: fixed
  - completeness/medium, lone CR shifts line numbers: fixed (fallback)
  - performance/medium, per-block parsing on Review: disclosed
  - completeness/low, baseline may not be settled: fixed by test (dialog and browser no-op)
  - completeness/low, nested items rewrite as one unit: disclosed (Out of Scope)
  - completeness/low, no generative test: fixed (seeded random edit/delete test)
- **Known limitations:** Review parses each block once; measured worst case about 3 s in jsdom on the
  largest sampled repository file. Nested sub-lists are one unit.
- **Status:** 9 fixed, 2 disclosed, 0 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Build it; define the matching rule and the fallback before building.
- **Findings:**
  - completeness/high, matching rule and fate of original-only blocks undefined: fixed (sequence
    alignment; original-only content is always kept). The suggested "drop it when both neighbours
    changed" was not taken: it removes content the user never saw.
  - smallest-option/medium, two overlapping preservers: fixed (the dialog calls one function;
    `restoreUntouchedTables` remains only inside the fallback)
  - completeness/medium, mixed markers inside a list: fixed
  - completeness/medium, gate undefined: fixed (whole-document fallback)
  - completeness/low, endings of new lines: fixed (the file's CRLF/LF)
  - complexity-cost/low, segmenter must agree with the serializer: fixed (round-trip tests)
- **Known limitations:** none
- **Status:** 6 fixed

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-07-markdown-save-fidelity/architecture_brief.md`
- **Verdicts:** glm=approve, openai=approve
- **Smallest thing that would do (per reviewers):** as proposed
- **Findings:** glm, simpler-alternative/low, line-level merge instead of blocks: rejected, a
  hard-wrapped paragraph comes back as one line and tilde fences differ on two separate lines,
  so lines cannot be paired without block structure.
- **Reconciliation:** the plan had listed line-level diff3 and source positions on nodes; block
  level stays.

## External Plan Review
- **Verdicts:** glm=approve, openai=revise
- **Findings:** look-alike blocks (openai high) and hidden-content placement (openai high, glm
  medium) fixed as above; context-free normalisation (glm, openai) fixed; ordered-list
  numbering: only the number changes; gate versus live document (openai medium) fixed: the
  result must read back as the live document or as the editor's own output.

## Code Review Cascade
- **spec:** pass.
- **code and external code:** hidden gaps overwriting each other (high), hidden-block group
  indexing, lazy continuation lines, table rows on insert, adjacent-list markers, 200-line
  function: fixed. Two look-alikes separated by a distinct block are still both rewritten when
  one is edited (conservative by design).
- **doubt:** merged blocks dropped a hidden line (high): fixed, the loss guard now counts what is
  written. Inner gaps of a copied range: fixed. Hidden lines inside an edited block: disclosed
  under Out of Scope.

## Confidence Calibration

- **Boundaries touched:** Markdown file written by the SmartViewer editor.
- **Empirical probes run:** 43 local skill files and 148 repository markdown files, real editor:
  saving without an edit is byte-identical for 43/43 and 148/148 (before: 7 and 22). One small
  edit per file changes 52 instead of 1096 lines (skills) and 458 instead of 11145 (repository);
  median 1.
- **Test Completeness Ledger:**

  | # | Testable behavior | Disposition | Evidence |
  |---|---|---|---|
  | 1 | No edit writes the file byte for byte | tested | `markdownSaveText.test.ts` "nothing edited", `MarkdownEditorModal.test.tsx` Save disabled |
  | 2 | One edited block changes only itself (LF, CRLF, mixed) | tested | `markdownSaveText.test.ts` "one block edited", `md-editor-untouched-blocks.spec.ts` |
  | 3 | List item edit, add, remove, renumber | tested | `markdownSaveText.test.ts` "lists" |
  | 4 | Hidden content between blocks never lost or duplicated | tested | `markdownSaveText.hidden.test.ts` (every delete and join combination) |
  | 5 | Look-alike blocks are not guessed at | tested | `markdownSaveText.hidden.test.ts` "does not guess" |
  | 6 | Table rows and padding | tested | `markdownSaveText.test.ts`, `md-editor-table-editing.spec.ts` |
  | 7 | Result reads back as the edited document, else fallback | tested | "writes an edit that matches the live document", lone-CR fallback |
- **Confidence-pattern check:** the first green unit run was followed by real findings from the
  file probe (gate too strict, ragged tables), so the probe was re-run after each fix.

## Verification (medium+)

- **Surface:** web
- **Runner command:** Playwright `e2e/flows/md-editor-untouched-blocks.spec.ts` on the isolated stack
- **Evidence path:** `.shipwright/runs/iterate-2026-12-07-markdown-save-fidelity/`
