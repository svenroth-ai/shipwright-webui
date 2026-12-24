# Chat: picture caption and label, and a shorter architecture document

Run: iterate-2026-12-24-chat-picture-labels-arch-trim. Intent: change. Complexity: small. Spec impact: none.

## Why
Ordered by the operator on 24 December 2026 after the pictures unit (PR #834): two optional visual hints of its visual review, and the always-loaded `architecture.md` stood at 79'992 of 80'000 allowed bytes.

## What changes
1. Sent pictures (`ChatSentFiles`): the caption Claude gave stands directly under the pictures, before the name line of a file without a picture, and in the text colour (`--chat-body`) instead of the muted one. Before, it followed the name line in the same muted style and read as part of that file.
2. Returned pictures in a step's detail (`ResultPictures`): a label of their own, "Picture" or "Pictures" by their number, in the existing detail label style, like "Input" and "Result".
3. `.shipwright/agent_docs/architecture.md`: the subsections "Org and leads" and "PTY host" of "Standing rules" move unchanged into the new `.shipwright/agent_docs/architecture_areas.md`; heading and one pointer line stay. 79'992 -> 69'263 bytes (69'090 before the pointer line named the moved chat rules, a code review finding).

## What does not change
No behaviour, no wire field, no server code, no criterion of FR-01.86 (the two picture criteria of iterate-2026-12-24-chat-claude-images hold as written). No motion. No new colour.

## Acceptance (checked by tests, no new spec criterion)
- The caption follows the pictures and precedes a file's name line.
- A step's returned pictures carry the label; a step without pictures has neither block nor label.
- The document guards (`doc-sync`, `claude-md-lean`, `agent-doc-ceiling`) stay green.

## Confidence Calibration
- **Boundaries touched:** none (presentation and a documentation move).
- **Empirical probes run:** full suite in WSL green (server 8893 tests, 8837 passed, 0 failed; client 7355 of 7355); browser gate on chat-pictures, chat-step-detail, chat-images for desktop, phone and tablet: 29 passed, 12 skipped, 0 failed; gated capture of both screens with visual review approve; document guards 140 + 5 passed.
- **Test Completeness Ledger:** three behaviours, all tested (caption order and colour; label with and without pictures; document size and guards); 0 untested.
- **Confidence-pattern check:** depth: unit tests on order and label, browser spec on three projects; breadth: both picture kinds, with and without pictures.
