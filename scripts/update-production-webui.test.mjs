import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { updateProductionWebui, verifyProductionWebui } from "./update-production-webui.mjs";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const write = (cwd, file, text) => writeFileSync(path.join(cwd, file), text);

test("production fetches exact main, protects changes and refuses stale or diverged updates", () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), "webui-production-")));
  try {
    git(fixture, "init", "--bare", "--initial-branch=main", "remote");
    const remote = path.join(fixture, "remote");
    git(fixture, "clone", remote, "producer");
    const producer = path.join(fixture, "producer");
    const checkout = path.join(fixture, "checkout");
    function identity(cwd) {
      git(cwd, "config", "user.name", "Synthetic Fixture");
      git(cwd, "config", "user.email", "fixture@example.invalid");
    }
    function commit(cwd, file, value) {
      write(cwd, file, value);
      git(cwd, "add", "--", file);
      git(cwd, "commit", "-m", "fixture update");
      return git(cwd, "rev-parse", "HEAD");
    }
    identity(producer);
    commit(producer, ".gitignore", "ignored.txt\n");
    const initial = commit(producer, "launcher.ps1", "old launcher");
    git(producer, "push", "origin", "main");
    git(fixture, "clone", remote, "checkout");
    identity(checkout);
    git(checkout, "remote", "set-url", "origin", "https://github.com/svenroth-ai/shipwright-webui.git");
    const fetch = (cwd, args, options) => {
      assert.equal(args.at(-2), "https://github.com/svenroth-ai/shipwright-webui");
      assert.ok(args.includes("--no-write-fetch-head"));
      assert.equal(options.env.GIT_TERMINAL_PROMPT, "0");
      assert.equal(options.timeout, 60_000);
      git(cwd, ...args.slice(0, -2), remote, args.at(-1));
    };
    const newest = commit(producer, "launcher.ps1", "new launcher");
    git(producer, "push", "origin", "main");
    write(checkout, "unrelated.txt", "keep");
    write(checkout, "launcher.ps1", "local edit");
    assert.throws(() => updateProductionWebui(checkout, fetch), /local tracked changes/);
    assert.equal(readFileSync(path.join(checkout, "launcher.ps1"), "utf8"), "local edit");
    write(checkout, "launcher.ps1", "old launcher");
    assert.throws(() => updateProductionWebui(checkout, () => { throw new Error("offline"); }), /Could not fetch/);
    assert.equal(git(checkout, "rev-parse", "HEAD"), initial);
    assert.equal(updateProductionWebui(checkout, fetch), newest);
    verifyProductionWebui(checkout, newest);
    assert.equal(readFileSync(path.join(checkout, "launcher.ps1"), "utf8"), "new launcher");
    assert.equal(readFileSync(path.join(checkout, "unrelated.txt"), "utf8"), "keep");
    assert.equal(git(checkout, "rev-parse", "origin/main"), initial);
    assert.equal(updateProductionWebui(checkout, fetch), newest);
    write(checkout, "ignored.txt", "private");
    write(checkout, "collision.txt", "private");
    write(producer, "ignored.txt", "upstream");
    git(producer, "add", "-f", "ignored.txt");
    git(producer, "commit", "-m", "ignored collision");
    git(producer, "push", "origin", "main");
    assert.throws(() => updateProductionWebui(checkout, fetch), /cannot fast-forward safely/);
    assert.equal(readFileSync(path.join(checkout, "ignored.txt"), "utf8"), "private");
    assert.equal(git(checkout, "rev-parse", "HEAD"), newest);
    renameSync(path.join(checkout, "ignored.txt"), path.join(checkout, "saved-ignored.txt"));
    commit(producer, "collision.txt", "upstream");
    git(producer, "push", "origin", "main");
    assert.throws(() => updateProductionWebui(checkout, fetch), /cannot fast-forward safely/);
    assert.equal(readFileSync(path.join(checkout, "collision.txt"), "utf8"), "private");
    commit(checkout, "local.txt", "ahead and diverged");
    assert.throws(() => updateProductionWebui(checkout, fetch), /cannot fast-forward safely/);
    assert.equal(git(checkout, "for-each-ref", "refs/shipwright/production"), "");
    git(checkout, "switch", "-c", "other");
    assert.throws(() => updateProductionWebui(checkout, fetch), /main branch/);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test("Windows launcher re-enters the changed script once before build", { skip: process.platform !== "win32" }, () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), "webui-launcher-")));
  try {
    const scripts = path.join(fixture, "scripts");
    mkdirSync(scripts);
    const source = readFileSync(new URL("./start-server-production.ps1", import.meta.url), "utf8");
    const guard = source.slice(0, source.indexOf("$repo   ="));
    const launcher = path.join(scripts, "start-server-production.ps1");
    const receipt = path.join(scripts, "receipt.txt");
    writeFileSync(launcher, guard + "\nAdd-Content -LiteralPath (Join-Path $PSScriptRoot 'receipt.txt') -Value 'old build'\n");
    const newText = guard + "\nAdd-Content -LiteralPath (Join-Path $PSScriptRoot 'receipt.txt') -Value 'new build'\n";
    write(scripts, "update-production-webui.mjs", `import { appendFileSync, writeFileSync } from "node:fs";
const receipt = ${JSON.stringify(receipt)};
if (process.argv[2] === "--verify") appendFileSync(receipt, "verify\\n");
else {
  appendFileSync(receipt, "fetch\\n");
  writeFileSync(${JSON.stringify(launcher)}, ${JSON.stringify(newText)});
  console.log("a".repeat(40));
}
`);
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", launcher], { timeout: 30_000 });
    assert.deepEqual(readFileSync(receipt, "utf8").trim().split(/\r?\n/), ["fetch", "verify", "new build"]);
    writeFileSync(launcher, guard + "\nexit 7\n");
    write(scripts, "update-production-webui.mjs", `console.log("a".repeat(40));`);
    assert.throws(() => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", launcher], { timeout: 30_000 }), (error) => error.status === 7);
    writeFileSync(launcher, guard + "\nthrow 'unexpected build'\n");
    write(scripts, "update-production-webui.mjs", `import { unlinkSync } from "node:fs";
unlinkSync(${JSON.stringify(launcher)});
console.log("a".repeat(40));
`);
    assert.throws(() => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", launcher], { timeout: 30_000 }), (error) => error.status === 1);
    writeFileSync(launcher, guard + "\nthrow 'unexpected build'\n");
    const powershell = path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "path"));
    env.Path = fixture;
    assert.throws(() => execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", launcher,
      "-PreparedWebuiRevision", "a".repeat(40)], { timeout: 30_000, env }), (error) => error.status === 1);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
