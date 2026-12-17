"""Tests for `is_generated_path` — the membership POLICY.

What counts as a producer-generated artifact, and — the half that matters on an
untrusted-input gate — what does NOT. Three things are deliberately outside the
set and pinned as such: dependency lockfiles, the authored files under
`.shipwright/agent_docs/`, and (this repo's own adaptation)
`server/src/test/fixtures/triage.jsonl`, an authored test fixture that a
basename rule would have swallowed (that family lives in
test_pr_review_generated_collisions.py).

The MECHANISM that consumes this policy — where a file section begins and ends —
is pinned in test_pr_review_filter.py. The test modules mirror the source split
(`pr_review_generated` vs `pr_review_diff_filter`) and each stays under the
source-size guideline.

Vendored from the canonical monorepo (plugins/shipwright-security/tests/
test_pr_review_filter.py); fixtures re-pointed to the WebUI tree.

LOCAL DIVERGENCE (decision 6c-6, campaign unit W6): the canonical copy pins that
`session_handoff.md` and `triage_inbox.md` exist. A project does not commit those
two local views, so here they only have to be ignored by the root `.gitignore`.
A re-sync that restores the existence pin must also restore the `.gitignore`
negation this change removed - do not take one without noticing the other.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

CI_DIR = Path(__file__).resolve().parent.parent  # scripts/ci
REPO_ROOT = CI_DIR.parent.parent
sys.path.insert(0, str(CI_DIR))

import pr_review_generated as G  # noqa: E402
import pr_review_lib as L  # noqa: E402


_EXPECTED_AGENT_DOCS = frozenset({
    ".shipwright/agent_docs/build_dashboard.md",
    ".shipwright/agent_docs/session_handoff.md",
    ".shipwright/agent_docs/triage_inbox.md",
})


def _ignored_by_root_rule(rel: str) -> bool:
    """The repo-root `.gitignore` ignores `rel` through an exact-path rule.

    `--verbose` names the rule's source, so `.git/info/exclude`, a global
    excludes file or a broad glob does not count: the answer is about the
    committed managed block only. `--no-index` makes it independent of whether
    the file is tracked or present. A git failure (exit 128, no git) fails the
    test loudly instead of reading as "not ignored".
    """
    done = subprocess.run(
        ["git", "check-ignore", "--verbose", "--no-index", "--", rel],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode in (0, 1), f"git check-ignore failed: {done.stderr.strip()}"
    if done.returncode == 1 or "\t" not in done.stdout:
        return False
    source, _line, pattern = done.stdout.split("\t", 1)[0].split(":", 2)
    return source == ".gitignore" and pattern == "/" + rel


def _tracked(rel: str) -> bool:
    """`rel` is in the git index (not merely a stray file on disk)."""
    done = subprocess.run(
        ["git", "ls-files", "--error-unmatch", "--", rel],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode in (0, 1), f"git ls-files failed: {done.stderr.strip()}"
    return done.returncode == 0


def _accounted_for(rel: str) -> bool:
    """`rel` is ignored by the committed root `.gitignore`, or tracked in the repo.

    The ignore rule is asked first, so a developer tree (where the local views
    exist on disk) and a clean CI checkout (where they do not) take the same path.
    """
    return _ignored_by_root_rule(rel) or _tracked(rel)


def _assert_generation_set(docs: frozenset[str]) -> None:
    """Accounting of every entry first, then the identity pin against the literal."""
    for rel in sorted(docs):
        assert _accounted_for(rel), f"{rel} is in the set but is neither tracked nor ignored by the repo"
    assert docs == _EXPECTED_AGENT_DOCS, f"generation set drifted: {sorted(docs)}"


def _section(path: str, body: str = "@@ -1 +1 @@\n-old\n+new\n") -> str:
    return f"diff --git a/{path} b/{path}\nindex 111..222 100644\n--- a/{path}\n+++ b/{path}\n{body}"


class TestIsGeneratedPath:
    def test_compliance_prefix(self):
        assert L.is_generated_path(".shipwright/compliance/dashboard.md")

    def test_the_three_regenerated_agent_docs(self):
        for name in ("build_dashboard.md", "session_handoff.md", "triage_inbox.md"):
            assert L.is_generated_path(f".shipwright/agent_docs/{name}"), name
        assert L.is_generated_path(".shipwright/agent_docs/iterates/run-x.json")
        assert L.is_generated_path(".shipwright/agent_docs/runtime/whatever.json")

    def test_authored_agent_docs_are_NOT_generated(self):
        """The directory is this repo's agent-instruction surface.

        A blanket `.shipwright/agent_docs/` prefix hid `architecture.md` (curated
        prose the churn resolver specifically refuses to auto-merge), the
        component inventory, and the hand-written conventions / decision log —
        from the one reviewer whose own system prompt orders it to BLOCK on an
        injected instruction in agent markdown. Same error as the lockfile one,
        one prefix earlier.
        """
        for name in ("architecture.md", "component_inventory.md", "conventions.md",
                     "decision_log.md", "known_issues.md", "design_tokens.md",
                     "test_status_overrides.md"):
            assert not L.is_generated_path(f".shipwright/agent_docs/{name}"), name

    def test_the_regenerated_agent_doc_set_is_exactly_three_and_each_is_accounted_for(self):
        """Both drift directions, as far as this repo can pin them.

        The canonical copy reads the monorepo's own churn allowlist
        (`shared/scripts/lib/churn_merge.AGENT_DOC_MDS`) as the SSoT; there is no
        Python `shared/` tree on this runner, so the three names are literal here
        - which makes them exactly the kind of registry that rots silently. The
        reverse direction is pinned against the repo itself, but NOT by requiring
        every file to exist: `session_handoff.md` and `triage_inbox.md` are local
        views a project does not commit (decision 6c-6), so a clean checkout has
        neither. Each name must instead be accounted for: tracked in the repo, or
        ignored by an exact rule of the root `.gitignore`. A renamed or misspelt
        entry is neither and turns this red (see the failure-case test below).
        """
        _assert_generation_set(G._GENERATED_AGENT_DOCS)

    def test_the_two_local_views_stay_ignored_by_an_exact_root_rule(self):
        """Decision 6c-6, pinned directly: the root `.gitignore` keeps ignoring
        both local views, so a re-added negation (the old "tracked on purpose"
        workaround) or a rule weakened to a glob turns this red. The general
        accounting above could not see that, because a tracked file passes it."""
        for name in ("session_handoff.md", "triage_inbox.md"):
            rel = f".shipwright/agent_docs/{name}"
            assert _ignored_by_root_rule(rel), f"{rel} is no longer ignored by an exact root rule"

    def test_a_dead_entry_is_not_accounted_for(self):
        """The failure case the relaxed check must still catch: a reviewer
        generation set whose entry points at nothing (an upstream rename, a typo).
        Without this, dropping the existence requirement would leave the reverse
        drift direction unpinned."""
        for dead in (
            ".shipwright/agent_docs/session_handoff.mdd",
            ".shipwright/agent_docs/session_hand_off.md",
            ".shipwright/agent_docs/triage_inbox",
            ".shipwright/agent_docs/renamed_view.md",
        ):
            assert not _accounted_for(dead), dead

    def test_dropping_a_view_from_the_set_breaks_generation(self):
        """A reviewer generation that lost one of the three names is rejected by
        the identity pin; one that gained a misspelt name is rejected by the
        accounting, each with its own message. The real set passes both."""
        full = G._GENERATED_AGENT_DOCS
        _assert_generation_set(full)  # the real set passes
        lost = frozenset(full - {".shipwright/agent_docs/triage_inbox.md"})
        misspelt = frozenset(
            (full - {".shipwright/agent_docs/triage_inbox.md"})
            | {".shipwright/agent_docs/triage_inbx.md"}
        )
        with pytest.raises(AssertionError, match="generation set drifted"):
            _assert_generation_set(lost)
        with pytest.raises(AssertionError, match="neither tracked nor ignored"):
            _assert_generation_set(misspelt)
        assert L.is_generated_path(".shipwright/agent_docs/triage_inbox.md")

    def test_changelog_drops_prefix(self):
        assert L.is_generated_path("CHANGELOG-unreleased.d/Added/foo_001.md")

    def test_a_lockfile_is_NOT_generated(self):
        """A dependency lockfile is reviewable, and on an untrusted PR it is the
        most reviewable thing in the diff — it is where a substituted or
        typosquatted package arrives, regenerated by whoever opened the PR.
        Filtering it hid every dependency change that shared a PR with one
        ordinary file. This repo ships two of them (server/ and client/ are
        independent npm workspaces), so the shape is routine here."""
        for lock in ("package-lock.json", "server/package-lock.json",
                     "client/package-lock.json", "uv.lock", "poetry.lock",
                     "Cargo.lock", "yarn.lock", "pnpm-lock.yaml"):
            assert not L.is_generated_path(lock), lock

    def test_state_logs(self):
        assert L.is_generated_path("shipwright_test_results.json")
        assert L.is_generated_path("shipwright_events.jsonl")
        assert L.is_generated_path(".shipwright/triage.jsonl")
        assert L.is_generated_path(".shipwright/triage.outbox.jsonl")


class TestReviewEvidenceExcluded:
    """A reviewer must not be fed the transcripts of prior reviews.

    `reviews.json` (record_review_pass) and the `*-external-*review*.json`
    replies (external_review) are tool-written records OF a review. Reviewing
    them is circular, and they are bulky.
    """

    RUN = ".shipwright/planning/iterate/iterate-2026-07-28-a-run"

    def test_review_record_is_excluded(self):
        assert L.is_generated_path(f"{self.RUN}/reviews.json")

    def test_raw_external_review_replies_are_excluded(self):
        for name in (
            "iterate-2026-07-28-a-run-external-review.json",
            "iterate-2026-07-28-a-run-external-code-review.json",
            "iterate-2026-07-28-a-run-external-code-review-head.json",
            "iterate-2026-07-28-a-run-external-code-review-final.json",
        ):
            assert L.is_generated_path(
                f".shipwright/planning/iterate/{name}"), name

    def test_the_iterate_spec_and_miniplan_stay_reviewable(self):
        """The narrow half of the rule, and the point of it.

        These are AUTHORED, they state the acceptance criteria, and they are
        the intent a reviewer should read the diff against. Excluding them
        would trade a size win for review quality.
        """
        assert not L.is_generated_path(
            ".shipwright/planning/iterate/2026-07-28-a-run.md")
        assert not L.is_generated_path(
            ".shipwright/planning/iterate/2026-07-28-a-run-miniplan.md")

    def test_a_json_elsewhere_under_planning_is_not_excluded(self):
        # The rule is scoped to the iterate run directory, not all planning.
        assert not L.is_generated_path(
            ".shipwright/planning/01-adopted/reviews.json")
        assert not L.is_generated_path("server/src/reviews.json")

    def test_an_unrelated_json_in_the_run_dir_is_not_excluded(self):
        assert not L.is_generated_path(f"{self.RUN}/result.json")

    def test_the_sections_are_dropped_from_a_real_diff(self):
        diff = (
            _section("server/src/core/launcher.ts")
            + _section(f"{self.RUN}/reviews.json")
            + _section(".shipwright/planning/iterate/run-external-review.json")
            + _section(".shipwright/planning/iterate/run.md")
        )
        filtered, excluded = L.filter_generated_paths(diff)

        assert "launcher.ts" in filtered
        assert "run.md" in filtered            # authored intent survives
        assert "reviews.json" not in filtered
        assert "external-review.json" not in filtered
        assert len(excluded) == 2

    def test_real_source_not_generated(self):
        assert not L.is_generated_path("server/src/core/path-guard.ts")
        assert not L.is_generated_path("scripts/ci/pr_review_lib.py")
        assert not L.is_generated_path(".github/workflows/ci.yml")
        # a hand-authored planning doc / ADR is source, not generated
        assert not L.is_generated_path(".shipwright/planning/adr/135-mission.md")
