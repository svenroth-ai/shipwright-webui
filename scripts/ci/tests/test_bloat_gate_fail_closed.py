"""The bloat gate stops instead of judging against an empty or shadowed baseline.

Two surfaces, run for real in throw-away git repositories: the shell guards of
`.github/workflows/bloat-check.yml` (taken straight out of the file, no copy to drift) and
`scripts/hooks/pre-commit`. Needs a real bash: skipped on Windows, runs on Linux, in WSL and in CI.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[3]
NEW = ".shipwright/config/shipwright_bloat_baseline.json"
OLD = "shipwright_bloat_baseline.json"
FULL = json.dumps({"version": 1, "entries": [{"path": "a.txt", "current": 5, "state": "grandfathered"}]})
EMPTY = json.dumps({"version": 1, "entries": []})

pytestmark = pytest.mark.skipif(
    sys.platform == "win32" or shutil.which("bash") is None, reason="needs a real bash (Linux, WSL or CI)")


def _step(name: str) -> str:
    wf = yaml.safe_load((ROOT / ".github" / "workflows" / "bloat-check.yml").read_text(encoding="utf-8"))
    for s in wf["jobs"]["bloat-check"]["steps"]:
        if s.get("name") == name and s.get("run"):
            return s["run"].replace("${{ steps.base.outputs.base_sha }}", "$BASE")
    raise AssertionError(f"workflow step not found: {name}")


CAPTURE = _step("Capture base baseline")
BUILD = _step("Build allowlist diff")


def _git(repo: Path, *args: str) -> str:
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, check=True, env=env).stdout.strip()


def _write(repo: Path, rel: str, text: str) -> None:
    p = repo / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


def _repo(tmp_path: Path, files: dict[str, str], links: dict[str, str] | None = None) -> tuple[Path, str]:
    repo = tmp_path / "repo"
    repo.mkdir()
    _git(repo, "init", "-q")
    _write(repo, "a.txt", "x")
    for rel, text in files.items():
        _write(repo, rel, text)
    for rel, target in (links or {}).items():
        (repo / rel).parent.mkdir(parents=True, exist_ok=True)
        os.symlink(target, repo / rel)
    _git(repo, "add", "-A")
    _git(repo, "commit", "-q", "-m", "base")
    return repo, _git(repo, "rev-parse", "HEAD")


def _run(body: str, repo: Path, base: str, tmp_path: Path) -> subprocess.CompletedProcess:
    scratch = tmp_path / "scratch"
    scratch.mkdir(exist_ok=True)
    script = body.replace("/tmp/", str(scratch) + "/")
    return subprocess.run(["bash", "-c", "set -e" + "\n" + script], cwd=repo, capture_output=True, text=True,
                          env={**os.environ, "BASE": base, "PATH": os.environ["PATH"]})


class TestCaptureBaseBaseline:
    def test_a_base_with_the_baseline_at_the_new_place_is_copied(self, tmp_path):
        repo, base = _repo(tmp_path, {NEW: FULL})
        done = _run(CAPTURE, repo, base, tmp_path)
        assert done.returncode == 0, done.stderr
        assert json.loads((tmp_path / "scratch" / "baseline_base.json").read_text(encoding="utf-8"))["entries"]

    def test_a_base_with_the_baseline_at_the_root_is_copied(self, tmp_path):
        repo, base = _repo(tmp_path, {OLD: FULL})
        assert _run(CAPTURE, repo, base, tmp_path).returncode == 0
        assert json.loads((tmp_path / "scratch" / "baseline_base.json").read_text(encoding="utf-8"))["entries"]

    def test_a_base_without_any_baseline_is_an_empty_one(self, tmp_path):
        repo, base = _repo(tmp_path, {})
        assert _run(CAPTURE, repo, base, tmp_path).returncode == 0
        assert json.loads((tmp_path / "scratch" / "baseline_base.json").read_text(encoding="utf-8"))["entries"] == []

    def test_a_base_commit_that_is_not_in_the_checkout_stops_the_job(self, tmp_path):
        repo, _ = _repo(tmp_path, {NEW: FULL})
        done = _run(CAPTURE, repo, "0" * 40, tmp_path)
        assert done.returncode != 0 and "not available" in done.stderr + done.stdout

    def test_a_base_with_a_baseline_at_both_places_stops_the_job(self, tmp_path):
        repo, base = _repo(tmp_path, {NEW: FULL, OLD: FULL})
        done = _run(CAPTURE, repo, base, tmp_path)
        assert done.returncode != 0 and "both" in done.stderr + done.stdout

    def test_a_base_with_a_link_at_the_shipwright_folder_stops_the_job(self, tmp_path):
        repo, base = _repo(tmp_path, {"elsewhere/config/shipwright_bloat_baseline.json": FULL}, {".shipwright": "elsewhere"})
        done = _run(CAPTURE, repo, base, tmp_path)
        assert done.returncode != 0 and "symlink" in done.stderr + done.stdout

    def test_a_base_with_a_link_as_the_baseline_stops_the_job(self, tmp_path):
        repo, base = _repo(tmp_path, {"other.json": FULL}, {NEW: "../../other.json"})
        done = _run(CAPTURE, repo, base, tmp_path)
        assert done.returncode != 0 and "symlink" in done.stderr + done.stdout

    def test_a_base_with_a_link_at_the_root_baseline_stops_the_job(self, tmp_path):
        repo, base = _repo(tmp_path, {"other.json": FULL}, {OLD: "other.json"})
        done = _run(CAPTURE, repo, base, tmp_path)
        assert done.returncode != 0 and "symlink" in done.stderr + done.stdout

    def test_a_base_with_a_link_at_the_config_folder_stops_the_job(self, tmp_path):
        repo, base = _repo(tmp_path, {"elsewhere/shipwright_bloat_baseline.json": FULL}, {".shipwright/config": "../elsewhere"})
        done = _run(CAPTURE, repo, base, tmp_path)
        assert done.returncode != 0 and "symlink" in done.stderr + done.stdout


class TestBuildAllowlistDiff:
    @staticmethod
    def _stage(tmp_path, base_json):
        scratch = tmp_path / "scratch"
        scratch.mkdir(exist_ok=True)
        (scratch / "baseline_base.json").write_text(base_json, encoding="utf-8")
        (scratch / "ratchet.json").write_text('{"status": "ok", "ratchets": []}', encoding="utf-8")

    def _head(self, tmp_path, files, links=None):
        repo, base = _repo(tmp_path, files, links)
        return repo, base

    def test_a_normal_head_builds_the_diff(self, tmp_path):
        repo, base = self._head(tmp_path, {NEW: FULL})
        (repo / "scripts" / "hooks").mkdir(parents=True)
        shutil.copy(ROOT / "scripts" / "hooks" / "build_bloat_diff.py", repo / "scripts" / "hooks")
        self._stage(tmp_path, FULL)
        done = _run(BUILD, repo, base, tmp_path)
        assert done.returncode == 0, done.stderr + done.stdout
        assert (tmp_path / "scratch" / "diff.md").stat().st_size > 0

    def test_a_head_with_the_baseline_at_both_places_stops_the_job(self, tmp_path):
        repo, base = self._head(tmp_path, {NEW: FULL, OLD: FULL})
        self._stage(tmp_path, FULL)
        done = _run(BUILD, repo, base, tmp_path)
        assert done.returncode != 0 and "both" in done.stderr + done.stdout

    def test_a_baseline_that_is_not_a_file_stops_the_job(self, tmp_path):
        repo, base = self._head(tmp_path, {NEW + "/x": "x"})
        self._stage(tmp_path, FULL)
        done = _run(BUILD, repo, base, tmp_path)
        assert done.returncode != 0 and "not a file" in done.stderr + done.stdout

    def test_a_root_baseline_that_is_not_a_file_stops_the_job(self, tmp_path):
        repo, base = self._head(tmp_path, {OLD + "/x": "x"})
        self._stage(tmp_path, FULL)
        done = _run(BUILD, repo, base, tmp_path)
        assert done.returncode != 0 and "project root is not a file" in done.stderr + done.stdout

    def test_a_linked_root_baseline_stops_the_job(self, tmp_path):
        repo, base = self._head(tmp_path, {"other.json": FULL}, {OLD: "other.json"})
        self._stage(tmp_path, FULL)
        done = _run(BUILD, repo, base, tmp_path)
        assert done.returncode != 0 and "symlink" in done.stderr + done.stdout

    def test_a_base_baseline_that_is_not_json_stops_the_job(self, tmp_path):
        repo, base = self._head(tmp_path, {NEW: FULL})
        self._stage(tmp_path, "not json")
        done = _run(BUILD, repo, base, tmp_path)
        assert done.returncode != 0 and "not valid JSON" in done.stderr + done.stdout

    def test_a_head_without_a_baseline_when_the_base_had_one_stops_the_job(self, tmp_path):
        repo, base = self._head(tmp_path, {})
        self._stage(tmp_path, FULL)
        done = _run(BUILD, repo, base, tmp_path)
        assert done.returncode != 0 and "enforce nothing" in done.stderr + done.stdout

    def test_a_head_without_a_baseline_when_the_base_had_none_is_fine(self, tmp_path):
        repo, base = self._head(tmp_path, {})
        (repo / "scripts" / "hooks").mkdir(parents=True)
        shutil.copy(ROOT / "scripts" / "hooks" / "build_bloat_diff.py", repo / "scripts" / "hooks")
        self._stage(tmp_path, EMPTY)
        done = _run(BUILD, repo, base, tmp_path)
        assert done.returncode == 0, done.stderr + done.stdout
        assert (tmp_path / "scratch" / "diff.md").exists()


def _hook(tmp_path: Path, files: dict[str, str], links: dict[str, str] | None = None) -> subprocess.CompletedProcess:
    repo, _ = _repo(tmp_path, files, links)
    (repo / "scripts" / "hooks").mkdir(parents=True, exist_ok=True)
    for name in ("pre-commit", "anti_ratchet_check.py"):
        # a Windows checkout may hold CRLF, which bash cannot run: copy with LF line endings
        data = (ROOT / "scripts" / "hooks" / name).read_bytes().replace(b"\r\n", b"\n")
        (repo / "scripts" / "hooks" / name).write_bytes(data)
    return subprocess.run(["bash", str(repo / "scripts" / "hooks" / "pre-commit")], cwd=repo, capture_output=True, text=True)


class TestPreCommitHook:
    def test_a_baseline_at_both_places_blocks_the_commit(self, tmp_path):
        done = _hook(tmp_path, {NEW: FULL, OLD: FULL})
        assert done.returncode == 1 and "both" in done.stderr

    def test_a_baseline_that_is_not_a_file_blocks_the_commit(self, tmp_path):
        done = _hook(tmp_path, {NEW + "/x": "x"})
        assert done.returncode == 1 and "not a file" in done.stderr

    def test_a_linked_root_baseline_blocks_the_commit(self, tmp_path):
        done = _hook(tmp_path, {"other.json": FULL}, {OLD: "other.json"})
        assert done.returncode == 1 and "symlink" in done.stderr

    def test_a_root_baseline_that_is_not_a_file_blocks_the_commit(self, tmp_path):
        done = _hook(tmp_path, {OLD + "/x": "x"})
        assert done.returncode == 1 and "project root is not a file" in done.stderr

    def test_no_baseline_at_all_lets_the_commit_through(self, tmp_path):
        assert _hook(tmp_path, {}).returncode == 0
