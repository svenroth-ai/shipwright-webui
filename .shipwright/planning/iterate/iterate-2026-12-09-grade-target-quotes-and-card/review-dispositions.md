# Review dispositions (iterate-2026-12-09-grade-target-quotes-and-card)

Round 1 (before the final commit): spec-reviewer REJECT (ssh:// without git@ was still accepted) -> fixed; code-reviewer medium (stale recent-path chip) -> fixed; doubt-reviewer high (empty list beside a remote target read as "nothing left") -> fixed, plus nested quotes, ssh double-@, plugin/shorthand comment -> fixed. All three reviewers re-run on the final commit 1ae0ebe85.

Final round, open items and their disposition:
- Visual baselines wizard-adopt.png and wizard-grade.png change (chip text, placeholder): regenerate with visual-baselines.yml after the push.
- Remote regex without end anchor, apostrophe in a single-quoted path, target_display comment, uv download wording, isRemote duplication, GradeResult.tsx at 299 lines: accepted or rebutted, they fail safe; follow-ups for Sven.
