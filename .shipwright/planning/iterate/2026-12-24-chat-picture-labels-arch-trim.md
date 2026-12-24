# Chat: picture caption and label, and a shorter architecture document

Run: iterate-2026-12-24-chat-picture-labels-arch-trim. Intent: change. Complexity: small. Spec impact: none.

## Why
Ordered by the operator on 24 December 2026 after the pictures unit (PR #834): two optional visual hints of its visual review, and the always-loaded `architecture.md` stood at 79'992 of 80'000 allowed bytes.

## What changes
1. Sent pictures (`ChatSentFiles`): the caption Claude gave stands directly under the pictures, before the name line of a file without a picture, and in the text colour (`--chat-body`) instead of the muted one. Before, it followed the name line in the same muted style and read as part of that file.
2. Returned pictures in a step's detail (`ResultPictures`): a label of their own, "Picture" or "Pictures" by their number, in the existing detail label style, like "Input" and "Result".
3. `.shipwright/agent_docs/architecture.md`: the subsections "Org and leads" and "PTY host" of "Standing rules" move unchanged into the new `.shipwright/agent_docs/architecture_areas.md`; heading and one pointer line stay. 79'992 -> 69'090 bytes.

## What does not change
No behaviour, no wire field, no server code, no criterion of FR-01.86 (the two picture criteria of iterate-2026-12-24-chat-claude-images hold as written). No motion. No new colour.

## Acceptance (checked by tests, no new spec criterion)
- The caption follows the pictures and precedes a file's name line.
- A step's returned pictures carry the label; a step without pictures has neither block nor label.
- The document guards (`doc-sync`, `claude-md-lean`, `agent-doc-ceiling`) stay green.

## Confidence Calibration
- **Boundaries touched:** none (presentation and a documentation move).
- **Empirical probes run:** see the finalization section below.
- **Test Completeness Ledger:** in `.shipwright/runs/<run>/ledger.json`.
- **Confidence-pattern check:** depth: unit tests on order and label, browser spec on three projects; breadth: both picture kinds, with and without pictures.
