# Iterate Spec: selftest-views

- **Run ID:** iterate-2026-12-17-selftest-views
- **Type:** change (campaign unit W6 of "Bugfixing minor Fixes", standalone)
- **Complexity:** medium (unit floor)
- **Status:** draft

## Goal
The vendored reviewer self-test must not require `.shipwright/agent_docs/session_handoff.md` and `triage_inbox.md` to exist in the repo tree. Decision 6c-6 says projects do not commit those two local views.

## Acceptance Criteria
- [ ] AC-1-agent: In a clean checkout where both files are removed from the index (and absent on disk), `python -m pytest scripts/ci/tests -q` passes (the command the "Reviewer Selftest" job runs).
- [ ] AC-2-agent: The old assertion (both files exist) fails in that same checkout, so the change is observable; the new test accounts for each of the three generated agent docs as "in the tree OR tracked OR ignored by an exact root `.gitignore` rule".
- [ ] AC-3-agent: A broken reviewer generation is still caught: a set entry that is misspelt/renamed (neither present nor ignored) fails the accounting test, and a set that lost one of the three names fails the size pin and the membership check.
- [ ] AC-4-agent: `git check-ignore` reports `/.shipwright/agent_docs/session_handoff.md` and `triage_inbox.md` ignored by the managed block (lines 131-132) after the stale negation is removed (`check-ignore -v`: source `.gitignore`, pattern `/.shipwright/agent_docs/<name>.md`, not a negation; asserted by rule, not by line number).

**Pre-build AC record (Step 2a):** `exempt` - no user- or operator-observable product behaviour changes (CI self-test, ignore rule, removal of two generated views).

## Spec Impact
- **Classification:** none
- **NONE justification:** CI self-test and repository hygiene for the vendored reviewer gate; no product FR describes it.

## Out of Scope
- Any change to `scripts/ci/pr_review_generated.py` (the generation set stays three names).
- The setup tooling in the Shipwright repo, the Leadwright repo, and the other campaign units.
- Removing `build_dashboard.md` (a tracked, authored-regenerated doc the self-test legitimately pins).

## Design Notes
n/a (no UI).

## Decision on the stale side (reported honestly)
Both the self-test pin and the `.gitignore` negation (lines 137-140 on main, comment "Tracked on purpose: the PR-review selftest ... requires these ... to exist") are stale, and they are one workaround: the negation exists only to keep the test green. The managed ignore block (131-132) is the canonical rule and stays. Removing the negation + the two index entries + relaxing the test is one coherent change; removing only the test would leave the negation defeating the setup-time untracking.

## Affected Boundaries
n/a - no serialized format changes. (`git check-ignore --no-index` is queried by the test; read-only.)

## Confidence Calibration
- **Boundaries touched:** none
- **Empirical probes run:** old test run against removed files fails (1 failed); new test file passes (16 passed); full `scripts/ci/tests` 824 passed, 28 skipped; mutation of a set entry (`triage_inbox.md` -> `triage_inbx.md`) makes 3 tests fail.
- **Test Completeness Ledger:** see F5.
- **Confidence-pattern check:** see F5.

## Verification (medium+)
- **Surface:** cli
- **Runner command:** `uv run --with pytest --with pyyaml python -m pytest scripts/ci/tests -q` from a clean worktree of the commit, without the two files
- **Evidence path:** `.shipwright/runs/iterate-2026-12-17-selftest-views/`

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Direction right; tighten the ignore provenance and prepare for the sensitive-path PR Review block.
- **Findings:** (1) check-ignore provenance/medium: fixed (`--verbose`, root `.gitignore` source, exact pattern). (2) exists() short-circuit/low: fixed (ignore rule first, then `git ls-files --error-unmatch`). (3) tautological dropped-name test/low: fixed (shared `_assert_generation_set`; `pytest.raises` on a lost and a misspelt set). (4) scripts/ci is a sensitive path, PR Review likely blocks/medium: disclosed - admin merge only under the standing rule (PR Review sole non-green required check, head pinned). (5) sibling branches/low: disclosed - PR body tells sibling units to drop the "restore from origin/main" step; open PRs touching the two files are listed before merge. (6) AC-4 line numbers/low: fixed.
- **Known limitations:** the UNITS file "Common" text still says to restore both views until W6 merges (campaign plan, out of scope here).
- **Status:** 4 fixed, 2 disclosed

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** low
- **Summary:** Worth building; subtractive; option A (relax test, drop negation, untrack views) is the smallest coherent fix.
- **Findings:** (1) completeness/low: brief lacked options - fixed? no, declined: the brief is intentionally minimal (nothing permanent is added). (2) vendored drift/medium: fixed - LOCAL DIVERGENCE note added to the test module docstring. (3) broad ignore could mask a dead entry/low: fixed - the test now requires the exact root-`.gitignore` rule via `check-ignore --verbose`. (4) PR-review consumer opening the files/low: checked - `pr_review_generated.py` uses the set for path-name matching only (no file reads).
- **Known limitations:** none
- **Status:** 2 fixed, 1 declined, 1 checked

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-17-selftest-views/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve (architecture call); plan call: glm=approve, openai=revise (all findings integrated)
- **Smallest thing that would do (per reviewers):** as proposed
- **Findings (external plan review):** openai/medium check-ignore provenance (accepted and fixed: --verbose, exact root rule, git failure asserts); openai/medium dropped-name vs independent expectation (accepted and fixed: `_EXPECTED_AGENT_DOCS`); openai/low tests-first ordering (accepted: old failure captured with files absent, new test run after negation removal); glm/medium working-tree .gitignore and exit 128 (fixed); glm/low other consumers (checked: git grep shows only text strings in client/server tests); glm/low line numbers (removed by comment text); glm/low ignored-but-not-generated (disclosed: the exact-rule check reduces it; the name set is pinned against an independent literal).
- **Reconciliation:** the plan had rejected keeping the files tracked and a size-only relaxation; both reviewers confirm the proposal is the smallest fix. Both architecture verdicts approve.

## Review Cascade
- **spec-reviewer:** PASS.
- **external code review (glm approve / openai revise):** openai/high "views still tracked" was an artifact of the filtered diff I sent (the deletions were not in it); the commit deletes both (`git show --stat`). openai/medium (direct ignore-rule pin): fixed (`test_the_two_local_views_stay_ignored_by_an_exact_root_rule`). openai/low ("in the tree" alternative): declined, the plan review replaced "exists on disk" by "tracked in the index" so a stray untracked file cannot satisfy it.
- **code-reviewer:** 2 low, fixed (accounting before identity pin with a message per guard; blank line).
- **doubt-reviewer:** 3 low, answered. (1) The generated-path filter still hides a force-added view from the AI reviewer: out of scope, predates the change, needs `git add -f`. (2) Sibling branches: `gh pr list` shows only draft #769 open and it does not touch either path; sibling runners must drop the "restore from origin/main" step (noted in the PR body; the campaign UNITS file is out of scope). (3) `.shipwright/compliance/dashboard.md` links to the untracked view: generated file, out of scope.
