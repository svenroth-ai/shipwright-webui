# Mini-Plan: markdown-save-fidelity

Run ID: iterate-2026-12-07-markdown-save-fidelity

## Files

| File | Change |
|---|---|
| `client/src/lib/markdownBlockPreserve.ts` | new: pure three-way block merge, normaliser injected |
| `client/src/lib/markdownBlockSegments.ts` | new: split markdown into top-level blocks / list items plus the gaps between them |
| `client/src/lib/markdownSaveText.ts` | new: wire merge to a headless editor normaliser; the only entry the dialog calls |
| `client/src/components/external/SmartViewer/MarkdownEditorDialog.tsx` | edit: `toDiff` calls that one entry (net fewer lines) |
| tests + one Playwright spec | new |

## Approach

Inputs: O = original body, B = editor serialization right after load, C = serialization now.

1. C equals B: return the original file text. Nothing was edited.
2. Split O, B, C into blocks with the editor's markdown-it configuration (`token.map`).
   Top-level lists are split into their items. Lines between blocks are "gaps".
3. Align O blocks with B blocks by their normalised form (parse the block alone with the
   editor, serialize it). Equal runs pair 1:1; mismatched runs form one opaque group.
   O blocks that normalise to nothing (invisible to the editor) are treated as gap text.
4. Align B with C by exact block text. A group whose B blocks are all unchanged and
   contiguous in C is emitted from O verbatim, line endings included. Others are emitted
   from C (edited tables keep today's padding rule; a rewritten bullet takes the list's
   original marker; a renumbered ordered item keeps its original lines and gets only the
   new number).
5. Gaps: between two blocks that were adjacent in O, O's gap; otherwise C's separator.
   Non-blank gap text (comments, link definitions) is never lost.
6. Verification gate: the merged body, parsed and serialized by the editor, must equal the
   parsed and serialized form of C. Otherwise, or on any exception, fall back to today's
   output (`restoreUntouchedTables`).

## Test strategy

TDD on the pure merge with the real editor as normaliser: every construct from the bug
report (no-op and edit-elsewhere), edit / insert / delete / reorder of blocks and list
items, CRLF and mixed endings, gate fallback, hidden content preserved. A corpus probe
over the repo's markdown files (no-op identity, one-block edit noise, fallback rate).
Playwright: open a file with the constructs, edit one paragraph, save, compare bytes.

## Alternative approaches

- Line-level three-way merge (diff3) of O, B, C without block structure.
- Carry source positions on ProseMirror nodes and serialize unchanged nodes from source.

Goal: saving from the rich-text editor leaves every unchanged part of a markdown file byte for byte.
Reason: the editor rewrote untouched parts, so the real edit drowned in the pre-save diff.
