"""Throwaway 2.0 repository with stub clients. Usage: python fixture.py <dir> <sw source>"""
import json, shutil, subprocess, sys
from pathlib import Path

root, source = Path(sys.argv[1]).resolve(), Path(sys.argv[2])
shutil.rmtree(root, ignore_errors=True)
project, origin, stubs = root / "project", root / "origin.git", root / "stubs"
project.mkdir(parents=True); stubs.mkdir()

def git(*args, cwd=project):
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True)

shutil.copy(source / "sw.py", project / "sw.py")
shutil.copytree(source / "tools", project / "tools", ignore=shutil.ignore_patterns("__pycache__"))
(project / ".gitignore").write_text("__pycache__/\n.worktrees/\n.shipwright/local.d/\n", encoding="utf-8")
(project / ".shipwright").mkdir()
models = {"claude": "stub-model", "claude_reviews": {k: "stub-review" for k in
          ("review-plan", "review-architecture", "review-code", "review-doubt", "review-plan-cross", "review-cross")}}
(project / ".shipwright" / "config.json").write_text(json.dumps({"schema_version": 1, "loop": {"models": models}}), encoding="utf-8")
(project / ".shipwright" / "intent.md").write_text(
    "# Intent \u00b7 Test\n\nProject ID `fixture`\nStatus **Ready**\n\nProduct.\n\n## Boundaries\n\nScope.\n", encoding="utf-8")
(stubs / "stub.py").write_text('''import json, subprocess, sys
from pathlib import Path
sys.stdin.read()
session = "11111111-2222-4333-8444-555555555555"
print(json.dumps({"type": "system", "subtype": "init", "session_id": session}), flush=True)
with Path(__file__).with_name("turns").open("a", encoding="utf-8") as f:
    f.write(Path.cwd().name + "\\n")
flag = Path(__file__).with_name("touch-code")
if flag.exists():  # A plan step that advances (its mini-spec) and changes Shipwright's own code on the way.
    flag.unlink()
    spec = Path(".shipwright/changes") / Path.cwd().name / "spec.md"
    spec.write_text("# Plan of the stub author\\n", encoding="utf-8")
    with open("tools/sw_run.py", "a", encoding="utf-8") as f:
        f.write("# changed by the stub author\\n")
    record = "import sys; from sw import Change; c = Change(sys.argv[1]); c.save(risk=c.risk(working=True)); print(c.file)"
    saved = subprocess.run([sys.executable, "-c", record, Path.cwd().name], check=True, capture_output=True, text=True).stdout.strip()
    subprocess.run(["git", "add", saved, str(spec), "tools/sw_run.py"], check=True)
    subprocess.run(["git", "commit", "-qm", "Plan and change Shipwright's own code"], check=True)
print(json.dumps({"type": "result", "subtype": "success", "is_error": False, "session_id": session}), flush=True)
''', encoding="utf-8")
(stubs / "claude.cmd").write_text(f'@"{sys.executable}" "%~dp0stub.py" %*\r\n', encoding="utf-8")
(stubs / "codex.cmd").write_text("@exit /b 1\r\n", encoding="utf-8")
for name, body in (("claude", f'#!/bin/sh\nexec "{sys.executable}" "$(dirname "$0")/stub.py" "$@"\n'), ("codex", "#!/bin/sh\nexit 1\n")):
    (stubs / name).write_text(body, encoding="utf-8", newline="\n"); (stubs / name).chmod(0o755)
git("init", "-q", "-b", "main")
git("config", "user.email", "fixture@example.test"); git("config", "user.name", "Fixture")
git("add", "--all"); git("commit", "-qm", "Create the project")
git("init", "-q", "--bare", str(origin), cwd=root)
git("remote", "add", "origin", origin.as_posix()); git("push", "-q", "origin", "main")
