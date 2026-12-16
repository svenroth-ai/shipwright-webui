import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { prepareLeadwrightInstall } from "./prepare-leadwright-install.mjs";

function write(root, relative, data) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
}

function git(cwd, ...args) {
  return execFileSync("git", ["-c", "user.name=Synthetic", "-c", "user.email=fixture@example.invalid", "-c", "core.hooksPath=.git/hooks", ...args],
    { cwd, stdio: "pipe", encoding: "utf8" }).trim();
}

function initialise(root, name) {
  mkdirSync(root);
  git(root, "init", "-b", "main", "-q");
  git(root, "remote", "add", "origin", `https://github.com/svenroth-ai/${name}.git`);
  write(root, "README.md", "synthetic fixture");
  git(root, "add", ".");
  git(root, "commit", "-qm", "base");
  git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
}

test("archive deployment reuses exact runtimes and leaves dirty or ahead sibling checkouts alone", () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), "organisation-deploy-")));
  try {
    const leadwright = path.join(fixture, "leadwright");
    const checker = path.join(fixture, "shipwright-skill-check");
    const webui = path.join(fixture, "shipwright-webui");
    const manifest = path.join(webui, "server", "dist", "leadwright-install.json");
    mkdirSync(path.dirname(manifest), { recursive: true });
    initialise(leadwright, "leadwright");
    initialise(checker, "shipwright-skill-check");
    const pkg = { name: "offline-fixture", version: "1.0.0", scripts: { build: "node build.mjs" } };
    write(leadwright, "package.json", JSON.stringify(pkg));
    write(leadwright, "package-lock.json", JSON.stringify({ name: pkg.name, version: pkg.version, lockfileVersion: 3, packages: { "": { name: pkg.name, version: pkg.version } } }));
    write(leadwright, "build.mjs", 'import fs from "node:fs"; fs.mkdirSync("dist/daemon", {recursive:true}); fs.writeFileSync("dist/daemon/index.js","// fixture");');
    write(leadwright, "bin/leadwright.mjs", 'console.log(JSON.stringify({contractVersion:2, commands:["setup init --stdin","daemon start --stdin"]}));');
    write(leadwright, "skills/leadwright-observer/SKILL.md", "# Observer");
    git(leadwright, "add", ".");
    git(leadwright, "commit", "-qm", "trusted Leadwright snapshot");
    const revision = git(leadwright, "rev-parse", "HEAD");
    git(leadwright, "update-ref", "refs/remotes/origin/main", revision);
    git(leadwright, "checkout", "--detach", "HEAD^");
    write(leadwright, "README.md", "local unstaged edit");
    write(leadwright, "node_modules/sentinel", "keep");
    for (const name of ["check_skills", "skill_score", "skill_intent", "control", "derive_requirements", "classify_acs", "trace_check", "enforce"]) {
      write(checker, `scripts/${name}.py`, "# synthetic fixture");
    }
    git(checker, "add", ".");
    git(checker, "commit", "-qm", "trusted local checker main");
    const runtime = `${revision}-${git(checker, "rev-parse", "HEAD")}`;
    assert.equal(prepareLeadwrightInstall(webui), true);
    assert.deepEqual(JSON.parse(readFileSync(manifest, "utf8")), { version: 1, available: true, runtime });
    assert.equal(readFileSync(path.join(leadwright, "README.md"), "utf8"), "local unstaged edit");
    assert.equal(readFileSync(path.join(leadwright, "node_modules/sentinel"), "utf8"), "keep");
    assert.notEqual(git(leadwright, "rev-parse", "HEAD"), revision);
    const bundle = path.join(webui, "server", ".leadwright-runtime", runtime, "leadwright", "dist", "daemon", "index.js");
    const stamp = statSync(bundle).mtimeMs;
    assert.equal(prepareLeadwrightInstall(webui), true);
    assert.equal(statSync(bundle).mtimeMs, stamp);
  } finally {
    const verified = realpathSync(fixture);
    assert.equal(path.relative(fixture, verified), "");
    assert.ok(path.basename(verified).startsWith("organisation-deploy-"));
    rmSync(verified, { recursive: true, force: true });
  }
});
