import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function command(executable, args, cwd, options = {}) {
  const run = spawnSync(executable, args, { cwd, encoding: "utf8", windowsHide: true, timeout: 180_000, ...options });
  if (run.status !== 0) throw new Error(`${executable} ${args[0]} did not complete`);
  return run.stdout?.trim() ?? "";
}

export function validateSibling(parent, repo) {
  const root = path.join(parent, repo);
  if (!lstatSync(root).isDirectory() || path.relative(root, realpathSync(root)) !== "") throw new Error(`${repo} is not an unlinked sibling checkout`);
  const git = (...args) => command("git", args, root);
  const origin = git("remote", "get-url", "origin").replace(/\.git$/, "");
  const expected = `svenroth-ai/${repo}`;
  if (![`https://github.com/${expected}`, `git@github.com:${expected}`, `ssh://git@github.com/${expected}`].includes(origin)) throw new Error(`${repo} origin is not recognised`);
  if (path.relative(root, git("rev-parse", "--show-toplevel")) !== "") throw new Error(`${repo} is not a checkout root`);
  const base = git("rev-parse", "refs/remotes/origin/main");
  const revision = repo === "leadwright" ? base : git("rev-parse", "refs/heads/main");
  git("merge-base", "--is-ancestor", base, revision);
  if (git("ls-tree", "-r", revision).split("\n").some((entry) => /^(120000|160000) /.test(entry))) throw new Error(`${repo} snapshot contains a link or submodule`);
  return { root, revision };
}

const checkerScripts = ["check_skills", "skill_score", "skill_intent", "control", "derive_requirements", "classify_acs", "trace_check", "enforce"];
const layout = (parent) => ({ leadwright: path.join(parent, "leadwright"), checker: path.join(parent, "shipwright-skill-check") });

function materialise(source, directory) {
  mkdirSync(directory);
  const archive = path.join(directory, `${randomUUID()}.tar`);
  command("git", ["archive", "--format=tar", "--output", archive, source.revision], source.root);
  try { command("tar", ["-xf", archive, "-C", directory], directory); }
  finally { unlinkSync(archive); }
}

function verifyRuntime(directory) {
  const { leadwright, checker } = layout(directory);
  for (const [root, files] of [[leadwright, ["skills/leadwright-observer/SKILL.md", "dist/daemon/index.js"]],
    [checker, checkerScripts.map((name) => `scripts/${name}.py`)]]) {
    if (path.relative(root, realpathSync(root)) !== "" || files.some((file) => !lstatSync(path.join(root, file)).isFile())) throw new Error("the Leadwright runtime is incomplete");
  }
  const contract = JSON.parse(command(process.execPath, ["bin/leadwright.mjs", "contract"], leadwright));
  if (contract.contractVersion !== 2 || !contract.commands?.includes("setup init --stdin") || !contract.commands?.includes("daemon start --stdin")) {
    throw new Error("Leadwright does not advertise organisation setup and daemon control");
  }
}

function buildRuntime(directory) {
  const install = ["ci", "--ignore-scripts", "--no-audit", "--no-fund"];
  const build = ["run", "build"];
  for (const args of [install, build]) {
    // These are constant npm subcommands. The selected directory is an argv-free cwd.
    if (process.platform === "win32") command("cmd.exe", ["/d", "/c", `npm ${args.join(" ")}`], directory, { stdio: "inherit" });
    else command("npm", args, directory, { stdio: "inherit" });
  }
}

export function prepareLeadwrightInstall(webuiRoot) {
  const manifest = path.join(webuiRoot, "server", "dist", "leadwright-install.json");
  const parent = path.dirname(realpathSync(webuiRoot));
  let receipt = { version: 1, available: false };
  try {
    const leadwright = validateSibling(parent, "leadwright");
    const checker = validateSibling(parent, "shipwright-skill-check");
    const version = `${leadwright.revision}-${checker.revision}`;
    const runtime = path.join(webuiRoot, "server", ".leadwright-runtime");
    mkdirSync(runtime, { recursive: true });
    if (path.relative(runtime, realpathSync(runtime)) !== "") throw new Error("the runtime location is redirected");
    const target = path.join(runtime, version);
    if (!existsSync(target)) {
      const staged = path.join(runtime, `stage-${randomUUID()}`);
      mkdirSync(staged);
      const snapshot = layout(staged);
      try {
        materialise(leadwright, snapshot.leadwright);
        materialise(checker, snapshot.checker);
        if (!existsSync(path.join(snapshot.leadwright, "skills", "leadwright-observer", "SKILL.md"))) throw new Error("the bundled Observer skill is missing from the fetched Leadwright main");
        buildRuntime(snapshot.leadwright);
        verifyRuntime(staged);
        try { renameSync(staged, target); }
        catch (error) { if (!existsSync(target)) throw error; }
      } finally {
        if (existsSync(staged) && path.relative(staged, realpathSync(staged)) === "" && path.relative(runtime, path.dirname(staged)) === "") {
          rmSync(staged, { recursive: true });
        }
      }
    }
    verifyRuntime(target);
    receipt = { version: 1, available: true, runtime: version };
  } catch (error) {
    console.warn(`Leadwright onboarding unavailable: ${error.message}. WebUI can still start.`);
  }
  const tmp = `${manifest}.${randomUUID()}.tmp`;
  writeFileSync(tmp, JSON.stringify(receipt) + "\n", { flag: "wx", mode: 0o600 });
  renameSync(tmp, manifest);
  return receipt.available;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepareLeadwrightInstall(path.resolve(fileURLToPath(new URL("..", import.meta.url))));
}
