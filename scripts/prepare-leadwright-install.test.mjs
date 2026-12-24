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
  const inheritedOverride = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
  delete process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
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
    const remote = path.join(fixture, "leadwright-remote.git");
    git(fixture, "init", "--bare", "-b", "main", remote);
    git(leadwright, "push", remote, "refs/heads/main:refs/heads/main");
    const stale = git(leadwright, "rev-parse", "HEAD");
    git(leadwright, "update-ref", "refs/remotes/origin/main", stale);
    const fetches = [];
    const fetch = (executable, args, cwd, options) => {
      assert.equal(executable, "git");
      assert.equal(cwd, leadwright);
      assert.equal(args.at(-2), "https://github.com/svenroth-ai/leadwright");
      assert.match(args.at(-1), /^refs\/heads\/main:refs\/shipwright\/install\//);
      for (const flag of ["--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--refmap="]) assert.ok(args.includes(flag));
      assert.equal(options.env.GIT_TERMINAL_PROMPT, "0");
      assert.equal(options.env.GCM_INTERACTIVE, "Never");
      assert.match(options.env.GIT_SSH_COMMAND, /BatchMode=yes/);
      assert.equal(options.timeout, 60000);
      fetches.push(args.at(-1));
      // Only the test transport changes. Git fetches real commits from a local bare remote.
      git(cwd, ...args.slice(0, -2), remote, args.at(-1));
    };
    const runtime = `${revision}-${git(checker, "rev-parse", "HEAD")}`;
    assert.equal(prepareLeadwrightInstall(webui, fetch), true);
    assert.deepEqual(JSON.parse(readFileSync(manifest, "utf8")), { version: 1, available: true, runtime });
    assert.equal(readFileSync(path.join(leadwright, "README.md"), "utf8"), "local unstaged edit");
    assert.equal(readFileSync(path.join(leadwright, "node_modules/sentinel"), "utf8"), "keep");
    assert.notEqual(git(leadwright, "rev-parse", "HEAD"), revision);
    const bundle = path.join(webui, "server", ".leadwright-runtime", runtime, "leadwright", "dist", "daemon", "index.js");
    const stamp = statSync(bundle).mtimeMs;
    assert.equal(prepareLeadwrightInstall(webui, fetch), true);
    assert.equal(statSync(bundle).mtimeMs, stamp);
    assert.equal(fetches.length, 2);
    assert.notEqual(fetches[0], fetches[1]);

    const producer = path.join(fixture, "producer");
    git(fixture, "clone", remote, producer);
    write(producer, "README.md", "new upstream content");
    git(producer, "add", "README.md");
    git(producer, "commit", "-qm", "new main");
    git(producer, "push", "origin", "main");
    const latest = git(producer, "rev-parse", "HEAD");
    assert.equal(prepareLeadwrightInstall(webui, fetch), true);
    const latestRuntime = `${latest}-${git(checker, "rev-parse", "HEAD")}`;
    assert.equal(JSON.parse(readFileSync(manifest, "utf8")).runtime, latestRuntime);
    assert.equal(readFileSync(path.join(webui, "server", ".leadwright-runtime", latestRuntime, "leadwright", "README.md"), "utf8"), "new upstream content");
    assert.equal(git(leadwright, "rev-parse", "HEAD"), stale);
    assert.equal(git(leadwright, "rev-parse", "refs/remotes/origin/main"), stale);
    assert.equal(git(leadwright, "for-each-ref", "refs/shipwright/install"), "");
    const receipt = readFileSync(manifest, "utf8");
    assert.throws(() => prepareLeadwrightInstall(webui, () => { throw new Error("synthetic offline"); }), /Check the network and GitHub access/);
    assert.equal(readFileSync(manifest, "utf8"), receipt);

    write(producer, "build.mjs", "process.exit(1);");
    git(producer, "add", "build.mjs");
    git(producer, "commit", "-qm", "broken build");
    git(producer, "push", "origin", "main");
    assert.throws(() => prepareLeadwrightInstall(webui, fetch), /Could not prepare Leadwright main/);
    assert.equal(readFileSync(manifest, "utf8"), receipt);
    assert.equal(statSync(bundle).mtimeMs, stamp);
    assert.equal(git(leadwright, "for-each-ref", "refs/shipwright/install"), "");

    const override = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
    try {
      process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT = path.join(fixture, "custom");
      assert.equal(prepareLeadwrightInstall(webui, () => assert.fail("explicit checkout fetched")), false);
      assert.equal(readFileSync(manifest, "utf8"), receipt);
    } finally {
      if (override === undefined) delete process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
      else process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT = override;
    }

    write(webui, ".env.local", 'SHIPWRIGHT_LEADWRIGHT_CHECKOUT="synthetic custom"\nUNRELATED_TEST_SETTING=private\n');
    assert.equal(prepareLeadwrightInstall(webui, () => assert.fail("file override fetched")), false);
    assert.equal(readFileSync(manifest, "utf8"), receipt);
    assert.equal(process.env.UNRELATED_TEST_SETTING, undefined);
    try {
      process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT = "";
      assert.throws(() => prepareLeadwrightInstall(webui, () => { throw new Error("synthetic fetch"); }), /Could not fetch and verify/);
      assert.equal(readFileSync(manifest, "utf8"), receipt);
    } finally {
      delete process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
    }
    write(webui, ".env.local", "");

    git(remote, "update-ref", "-d", "refs/heads/main");
    assert.throws(() => prepareLeadwrightInstall(webui, fetch), /Could not fetch and verify/);
    assert.equal(readFileSync(manifest, "utf8"), receipt);

    const optionalWebui = path.join(fixture, "optional-host", "shipwright-webui");
    mkdirSync(path.join(optionalWebui, "server", "dist"), { recursive: true });
    assert.equal(prepareLeadwrightInstall(optionalWebui, () => assert.fail("missing sibling fetched")), false);

    git(leadwright, "remote", "set-url", "origin", "https://example.invalid/unrecognised");
    assert.equal(prepareLeadwrightInstall(webui, () => assert.fail("unverified origin fetched")), false);
    assert.deepEqual(JSON.parse(readFileSync(manifest, "utf8")), { version: 1, available: false });
  } finally {
    if (inheritedOverride !== undefined) process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT = inheritedOverride;
    const verified = realpathSync(fixture);
    assert.equal(path.relative(fixture, verified), "");
    assert.ok(path.basename(verified).startsWith("organisation-deploy-"));
    rmSync(verified, { recursive: true, force: true });
  }
});
