# Architecture Brief: selftest-views

## The problem
The required "Reviewer Selftest" CI check asserts that two local view files (a session hand-off view and a triage inbox view, both rebuilt by local tooling and by decision no longer committed by projects) exist in the repository. To keep that check green, a `.gitignore` exception re-tracks them, which fights the tooling that stages their removal at every iterate worktree setup.

## What would newly, permanently exist
Nothing. This changes machinery that already exists: one self-test assertion, one `.gitignore` exception, and two tracked files.
