# Review dispositions (iterate-2026-12-09-grade-target-quotes-and-card)

Round 1 (before the final commit): spec-reviewer REJECT (ssh:// without git@ was still accepted) -> fixed; code-reviewer medium (stale recent-path chip) -> fixed; doubt-reviewer high (empty list beside a remote target read as "nothing left") -> fixed, plus nested quotes, ssh double-@, plugin/shorthand comment -> fixed. All three reviewers re-run on the final commit 1ae0ebe85.

Final round, open items and their disposition:
- Visual baselines wizard-adopt.png and wizard-grade.png change (chip text, placeholder): regenerate with visual-baselines.yml after the push.
- Remote regex without end anchor, apostrophe in a single-quoted path, target_display comment, uv download wording, isRemote duplication, GradeResult.tsx at 299 lines: accepted or rebutted, they fail safe; follow-ups for Sven.

Re-run on e3ad7f140 (only two requirement tags added to reportShape.test.ts): spec approve, code approve no findings, doubt four low:
- Older plugin could list gh requests but not the clone as a complete receipt; browser /tree/ and /blob/ URLs pass and then fail late; "exactly" in the comment overclaims; grade-pill-legibility spec now renders the unknown receipt (asserts nothing about it): accepted, fail safe, follow-ups.
- Baseline regeneration: inspect that only chip and placeholder regions change, and pin the merge to the head that includes the baseline commit.
