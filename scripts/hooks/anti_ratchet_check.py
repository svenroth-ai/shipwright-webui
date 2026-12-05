#!/usr/bin/env python3
"""Self-contained bloat anti-ratchet gate for the shipwright-webui repo.

Vendored from the canonical shipwright implementation at
``shared/scripts/hooks/anti_ratchet_check.py`` +
``shared/scripts/lib/anti_ratchet.py``. The webui has no Python
``shared/`` tree, so this single file packs the reader + the rule.

# canonical-source-hash: 18cf79f018e44ea9917cc40aff497c3093161c3241002329db7d5a76057a3dbe
# canonical-source-repo: https://github.com/svenroth-ai/shipwright
# canonical-source-paths:
#   shared/scripts/lib/anti_ratchet.py
#   shared/scripts/hooks/anti_ratchet_check.py
# canonical-source-version: iterate-2026-06-17-anti-ratchet-corrupt-failclosed
# canonical-source-hash = sha256(anti_ratchet.py || anti_ratchet_check.py)
# local adaptation (iterate-2026-12-04-webui-config-new-place): the baseline is
# read from .shipwright/config/ first, then the repo root (release 0.38.0 layout);
# canonical asks its shared path module, which this repo does not have.
# local adaptation (iterate-2026-12-05-webui-bloat-gate-failclosed): default_baseline also
# fails closed on a baseline at both places, one that is not a file or a link at the root,
# and an unreadable baseline no longer reads as "fail-open" (same change as leadwright #185).

Block rule (state-agnostic): for every entry in
``shipwright_bloat_baseline.json``, if measured-LOC > entry.current
→ exit 1. New crossings outside the baseline are advisory. An ABSENT
baseline → fail-open exit 0; a PRESENT-but-malformed baseline →
fail-closed exit 1 (a corrupt baseline must not silently disable the gate).

Iron-Law block body adapted from ``obra/superpowers``
verification-before-completion (MIT, © Jesse Vincent).
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

BASELINE_FILENAME = "shipwright_bloat_baseline.json"


def default_baseline(project_root: Path) -> Path:
    """The baseline at its new place when it is there, else at the repo root.

    Fail closed on anything that could let a different file than the reviewed one decide: a link on the
    way, a baseline that is not a file, or a baseline at both places."""
    moved = project_root / ".shipwright" / "config" / BASELINE_FILENAME
    root = project_root / BASELINE_FILENAME
    if any(p.is_symlink() for p in (moved, moved.parent, moved.parent.parent, root)):
        raise ValueError("refusing a symlinked .shipwright, config folder or baseline")
    if moved.exists() and not moved.is_file():
        raise ValueError("the baseline at the new place is not a file")
    if root.exists() and not root.is_file():
        raise ValueError("the baseline at the project root is not a file")
    if moved.is_file() and root.exists():
        raise ValueError("a baseline exists at both the new place and the project root (remove the root copy)")
    return moved if moved.is_file() else root


def _normalize(p: str) -> str:
    if not p:
        return p
    s = p.replace("\\", "/")
    while s.startswith("./"):
        s = s[2:]
    return s


def _measure_worktree(project_root: Path, rel_path: str) -> int | None:
    p = project_root / rel_path
    if not p.is_file():
        return None
    try:
        with p.open("rb") as fh:
            return fh.read().count(b"\n")
    except OSError:
        return None


def _measure_staged(project_root: Path, rel_path: str) -> int | None:
    try:
        res = subprocess.run(
            ["git", "show", f":{rel_path}"],
            cwd=str(project_root), capture_output=True,
        )
    except FileNotFoundError:
        return None
    if res.returncode != 0:
        return None
    return res.stdout.count(b"\n")


def _staged_paths(project_root: Path) -> set[str]:
    try:
        res = subprocess.run(
            ["git", "diff", "--cached", "--name-only"],
            cwd=str(project_root), capture_output=True, text=True,
        )
    except FileNotFoundError:
        return set()
    if res.returncode != 0:
        return set()
    return {p.strip() for p in res.stdout.splitlines() if p.strip()}


def _load_baseline(target: Path) -> dict | None:
    if not target.is_file():
        return None
    try:
        doc = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:  # ValueError: invalid JSON and invalid UTF-8 alike
        print(
            f"anti_ratchet: baseline unreadable ({exc!r})",
            file=sys.stderr,
        )
        return None
    if not isinstance(doc, dict):
        return None
    entries = doc.get("entries")
    if not isinstance(entries, list):
        return None
    for entry in entries:
        if isinstance(entry, dict) and isinstance(entry.get("path"), str):
            entry["path"] = _normalize(entry["path"])
    return doc


def _classify(
    project_root: Path, entries: list[dict], mode: str
) -> tuple[list[dict], list[dict]]:
    ratchets: list[dict] = []
    stale: list[dict] = []
    staged = _staged_paths(project_root) if mode == "staged" else None

    for entry in entries:
        path = entry.get("path")
        current = entry.get("current")
        if not isinstance(path, str) or not isinstance(current, int):
            continue

        if mode == "staged":
            if staged is None or path not in staged:
                continue
            measured = _measure_staged(project_root, path)
            if measured is None:
                stale.append({"path": path, "reason": "staged-delete"})
                continue
        else:
            measured = _measure_worktree(project_root, path)
            if measured is None:
                stale.append({"path": path, "reason": "missing"})
                continue

        if measured > current:
            ratchets.append({
                "path": path,
                "baseline_current": current,
                "measured": measured,
                "state": entry.get("state", "grandfathered"),
                "adr": entry.get("adr"),
            })
    return ratchets, stale


def _emit_block(ratchets: list[dict], stream) -> None:
    print("=" * 72, file=stream)
    print("ANTI-RATCHET BLOCK — bloat baseline violation", file=stream)
    print("=" * 72, file=stream)
    print(
        "Iron Law: a file's measured LOC must not exceed its baseline "
        "`current` value.",
        file=stream,
    )
    print("", file=stream)
    print(f"{'path':<60}  {'baseline':>10}  {'measured':>10}", file=stream)
    print(f"{'-' * 60}  {'-' * 10}  {'-' * 10}", file=stream)
    for r in ratchets:
        print(
            f"{r['path']:<60}  {r['baseline_current']:>10}  "
            f"{r['measured']:>10}",
            file=stream,
        )
    print("", file=stream)
    print("Remediations: shrink the file, split it, or write a bloat-", file=stream)
    print(
        "exception ADR (see shipwright "
        ".shipwright/planning/adr/_template-bloat-exception.md).",
        file=stream,
    )
    print("=" * 72, file=stream)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="anti_ratchet_check",
        description="Bloat-baseline anti-ratchet gate (webui-vendored).",
    )
    parser.add_argument("--project-root", default=".")
    parser.add_argument("--baseline", default=None)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--staged", dest="mode", action="store_const", const="staged",
        help="Measure staged content (pre-commit). DEFAULT.",
    )
    mode.add_argument(
        "--worktree", dest="mode", action="store_const", const="worktree",
        help="Measure files on disk (CI).",
    )
    parser.add_argument("--json", action="store_true")
    parser.set_defaults(mode="staged")
    args = parser.parse_args(argv)

    project_root = Path(args.project_root).resolve()
    try:
        baseline_path = Path(args.baseline) if args.baseline else default_baseline(project_root)
        if args.baseline and baseline_path.is_symlink():
            raise ValueError("refusing a symlinked baseline")
    except ValueError as exc:  # a link could shadow the reviewed baseline: never a silent skip
        print(f"anti_ratchet_check: {exc} - failing closed", file=sys.stderr)
        if args.json:
            print(json.dumps({"status": "error", "reason": "refused-baseline", "ratchets": []}))
        return 1
    doc = _load_baseline(baseline_path)
    if doc is None:
        # A PRESENT-but-unreadable/malformed/wrong-shape baseline must NOT
        # silently disable the gate: fail-open here would let a real ratchet
        # sail through under a broken baseline. Fail CLOSED. A genuinely ABSENT
        # baseline (fresh repo) still fails open.
        if baseline_path.is_file():
            print(
                f"anti_ratchet_check: baseline at {baseline_path} exists but is "
                "unreadable or malformed — failing closed (a corrupt baseline must "
                "not disable the gate). Fix or regenerate it.",
                file=sys.stderr,
            )
            if args.json:
                print(json.dumps(
                    {"status": "error", "reason": "malformed-baseline", "ratchets": []}
                ))
            return 1
        print(
            f"anti_ratchet_check: baseline not found at {baseline_path} "
            "— skipping check (fail-open)",
            file=sys.stderr,
        )
        if args.json:
            print(json.dumps({"status": "skipped", "ratchets": []}))
        return 0

    entries = doc.get("entries", [])
    ratchets, stale = _classify(project_root, entries, args.mode)

    if stale:
        head = ", ".join(s["path"] for s in stale[:5])
        tail = f" + {len(stale) - 5} more" if len(stale) > 5 else ""
        print(
            f"anti_ratchet_check: stale baseline entries (advisory): {head}{tail}",
            file=sys.stderr,
        )

    if args.json:
        print(json.dumps({
            "status": "block" if ratchets else "ok",
            "ratchets": ratchets,
            "stale": stale,
            "mode": args.mode,
        }))

    if ratchets:
        _emit_block(ratchets, sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
