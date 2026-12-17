# Mini-Plan: selftest-views

Run ID: iterate-2026-12-17-selftest-views

## Files
- edit `scripts/ci/tests/test_pr_review_generated.py`: replace the existence pin with an accounting check (in tree OR ignored by committed `.gitignore`, via `git check-ignore --no-index`), add the dead-entry failure case and the dropped-name case.
- edit `.gitignore`: remove the 5-line "Tracked on purpose" negation block.
- delete from the index (`git rm --cached`): `.shipwright/agent_docs/session_handoff.md`, `.shipwright/agent_docs/triage_inbox.md`.

## Work breakdown
1. Tests first: new accounting test + failure-case tests; run against the tree with the files removed (old test red, new green).
2. Remove the negation, untrack the two files.
3. Verify from a clean checkout (git worktree of the commit, no local copies): `pytest scripts/ci/tests`.
4. Mutation check: misspell a set entry -> tests red.

## Test strategy
pytest only. No E2E surface (surface=cli).

## Alternative approach
Keep the files tracked and just keep the test as is. Rejected: it contradicts decision 6c-6 and every iterate worktree setup stages their removal.
Another alternative: relax the test to "set size == 3" only. Rejected: it drops the reverse drift direction (dead entries) the test exists for.
