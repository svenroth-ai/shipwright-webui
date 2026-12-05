"""@covers FR-01.03

Release 0.38.0 moved the project configs from the repo root into .shipwright/config/.

The two vendored scripts that read one of them (`accepted_risks.register_path`,
`anti_ratchet_check.default_baseline`) look at the new place first and fall back to
the root, so a project works before AND after its own migration.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import pytest

CI_DIR = Path(__file__).resolve().parents[1]
HOOKS_DIR = CI_DIR.parent / "hooks"
for _d in (str(CI_DIR), str(HOOKS_DIR)):
    if _d not in sys.path:
        sys.path.insert(0, _d)

import accepted_risks as AR  # noqa: E402
import anti_ratchet_check as ARC  # noqa: E402

NEW = Path(".shipwright") / "config"


def _touch(root: Path, rel: Path) -> Path:
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("x", encoding="utf-8")
    return p


class TestRegisterPath:
    def test_the_new_place_wins_when_the_file_is_there(self, tmp_path):
        _touch(tmp_path, NEW / AR.REGISTER_NAME)
        _touch(tmp_path, Path(AR.REGISTER_NAME))
        assert AR.register_path(tmp_path) == tmp_path / NEW / AR.REGISTER_NAME

    def test_the_root_is_the_fallback_before_the_move(self, tmp_path):
        _touch(tmp_path, Path(AR.REGISTER_NAME))
        assert AR.register_path(tmp_path) == tmp_path / AR.REGISTER_NAME
        assert AR.register_exists(tmp_path)

    def test_a_missing_register_points_at_the_root_and_does_not_exist(self, tmp_path):
        assert AR.register_path(tmp_path) == tmp_path / AR.REGISTER_NAME
        assert not AR.register_exists(tmp_path)


class TestSymlinkedConfigFolder:
    """A link on the way to the moved files must not shadow the reviewed ones: refused, never a silent skip."""

    def _link(self, root: Path, where: str) -> None:
        (root / "elsewhere" / ".shipwright" / "config").mkdir(parents=True)
        for name in (AR.REGISTER_NAME, ARC.BASELINE_FILENAME):
            (root / "elsewhere" / ".shipwright" / "config" / name).write_text("x", encoding="utf-8")
        try:
            if where == "shipwright":
                (root / ".shipwright").symlink_to(root / "elsewhere" / ".shipwright", target_is_directory=True)
            elif where == "config":
                (root / ".shipwright").mkdir()
                (root / ".shipwright" / "config").symlink_to(
                    root / "elsewhere" / ".shipwright" / "config", target_is_directory=True)
            else:  # the file itself
                (root / ".shipwright" / "config").mkdir(parents=True)
                for name in (AR.REGISTER_NAME, ARC.BASELINE_FILENAME):
                    (root / ".shipwright" / "config" / name).symlink_to(
                        root / "elsewhere" / ".shipwright" / "config" / name)
        except (OSError, NotImplementedError):
            if os.environ.get("CI", "").lower() in ("true", "1"):
                pytest.fail("symlinks are unavailable in CI, so the link guards went UNTESTED")
            pytest.skip("symlinks are not available here (local dev); runs in CI")

    LINKS = ("shipwright", "config", "file")

    def test_the_register_refuses_a_link_anywhere_on_the_way(self, tmp_path_factory):
        for where in self.LINKS:
            root = tmp_path_factory.mktemp(f"reg-{where}")
            self._link(root, where)
            with pytest.raises(AR.RegisterError):
                AR.register_path(root)

    def test_the_baseline_refuses_a_link_anywhere_on_the_way(self, tmp_path_factory):
        for where in self.LINKS:
            root = tmp_path_factory.mktemp(f"base-{where}")
            self._link(root, where)
            with pytest.raises(ValueError):
                ARC.default_baseline(root)

    def test_main_fails_closed_on_a_link_instead_of_skipping(self, tmp_path, capsys):
        self._link(tmp_path, "config")
        assert ARC.main(["--project-root", str(tmp_path), "--worktree"]) == 1
        assert "failing closed" in capsys.readouterr().err


class TestDefaultBaseline:
    def test_the_new_place_is_used_when_the_file_is_there(self, tmp_path):
        _touch(tmp_path, NEW / ARC.BASELINE_FILENAME)
        assert ARC.default_baseline(tmp_path) == tmp_path / NEW / ARC.BASELINE_FILENAME

    def test_the_root_is_the_fallback_before_the_move(self, tmp_path):
        _touch(tmp_path, Path(ARC.BASELINE_FILENAME))
        assert ARC.default_baseline(tmp_path) == tmp_path / ARC.BASELINE_FILENAME

    def test_main_reads_a_baseline_from_the_new_place(self, tmp_path, capsys):
        _touch(tmp_path, NEW / ARC.BASELINE_FILENAME).write_text(
            '{"version": 1, "entries": []}', encoding="utf-8")
        assert ARC.main(["--project-root", str(tmp_path), "--worktree"]) == 0
        assert "baseline not found" not in capsys.readouterr().err

    def test_both_places_fail_closed(self, tmp_path):
        _touch(tmp_path, NEW / ARC.BASELINE_FILENAME)
        _touch(tmp_path, Path(ARC.BASELINE_FILENAME))
        with pytest.raises(ValueError, match="both"):
            ARC.default_baseline(tmp_path)

    def test_a_baseline_that_is_not_a_file_fails_closed(self, tmp_path):
        (tmp_path / NEW / ARC.BASELINE_FILENAME).mkdir(parents=True)
        with pytest.raises(ValueError, match="not a file"):
            ARC.default_baseline(tmp_path)
        (tmp_path / ARC.BASELINE_FILENAME).mkdir()
        (tmp_path / NEW / ARC.BASELINE_FILENAME).rmdir()
        with pytest.raises(ValueError, match="not a file"):
            ARC.default_baseline(tmp_path)

    def test_main_fails_closed_on_both_places(self, tmp_path, capsys):
        for rel in (NEW / ARC.BASELINE_FILENAME, Path(ARC.BASELINE_FILENAME)):
            _touch(tmp_path, rel).write_text('{"version": 1, "entries": []}', encoding="utf-8")
        assert ARC.main(["--project-root", str(tmp_path), "--worktree"]) == 1
        assert "failing closed" in capsys.readouterr().err

    def test_a_baseline_with_invalid_utf8_fails_closed_not_with_a_traceback(self, tmp_path, capsys):
        _touch(tmp_path, NEW / ARC.BASELINE_FILENAME).write_bytes(b"\xff\xfe{")
        assert ARC.main(["--project-root", str(tmp_path), "--worktree"]) == 1
        assert "failing closed" in capsys.readouterr().err

    def test_an_explicit_baseline_that_is_a_symlink_is_refused(self, tmp_path, capsys):
        target = _touch(tmp_path, Path("real.json"))
        target.write_text('{"version": 1, "entries": []}', encoding="utf-8")
        link = tmp_path / "linked.json"
        try:
            os.symlink(target, link)
        except (OSError, NotImplementedError):
            pytest.skip("this host cannot create symlinks")
        assert ARC.main(["--project-root", str(tmp_path), "--baseline", str(link), "--worktree"]) == 1
        assert "symlinked baseline" in capsys.readouterr().err

    def test_a_refused_baseline_still_answers_json_in_json_mode(self, tmp_path, capsys):
        for rel in (NEW / ARC.BASELINE_FILENAME, Path(ARC.BASELINE_FILENAME)):
            _touch(tmp_path, rel).write_text('{"version": 1, "entries": []}', encoding="utf-8")
        assert ARC.main(["--project-root", str(tmp_path), "--worktree", "--json"]) == 1
        assert json.loads(capsys.readouterr().out)["reason"] == "refused-baseline"
