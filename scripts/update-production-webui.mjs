import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function git(root, args, options = {}) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, timeout: 60_000, ...options });
  if (result.status !== 0) throw new Error("Git could not complete the requested operation.");
  return result.stdout.trim();
}

function checkCheckout(root) {
  if (path.relative(realpathSync(root), realpathSync(git(root, ["rev-parse", "--show-toplevel"]))) !== "") {
    throw new Error("Start production from the WebUI checkout root.");
  }
  const origin = git(root, ["remote", "get-url", "origin"]).replace(/\.git$/, "");
  const repository = "svenroth-ai/shipwright-webui";
  if (![`https://github.com/${repository}`, `git@github.com:${repository}`, `ssh://git@github.com/${repository}`].includes(origin)) {
    throw new Error("WebUI origin is not the trusted GitHub repository.");
  }
  if (git(root, ["branch", "--show-current"]) !== "main") throw new Error("Production requires the WebUI main branch.");
  if (git(root, ["status", "--porcelain", "--untracked-files=no"])) {
    throw new Error("WebUI has local tracked changes. Save them separately before retrying production startup.");
  }
  return origin;
}

export function verifyProductionWebui(root, revision) {
  checkCheckout(root);
  if (!/^[a-f0-9]{40}$/.test(revision) || git(root, ["rev-parse", "HEAD"]) !== revision) {
    throw new Error("WebUI changed during production preparation. Retry startup.");
  }
}

export function updateProductionWebui(root, fetch = git) {
  const origin = checkCheckout(root);
  const ref = `refs/shipwright/production/${randomUUID()}`;
  try {
    try {
      fetch(root, ["-c", "credential.interactive=never", "fetch", "--no-tags", "--no-recurse-submodules",
        "--no-auto-maintenance", "--no-write-fetch-head", "--refmap=", origin, `refs/heads/main:${ref}`], {
        timeout: 60_000, stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "Never", GIT_SSH_COMMAND: "ssh -o BatchMode=yes", GIT_SSH_VARIANT: "ssh" },
      });
    } catch {
      throw new Error("Could not fetch WebUI main. Check network and GitHub access, then retry.");
    }
    const revision = git(root, ["rev-parse", "--verify", `${ref}^{commit}`]);
    if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("Could not verify the fetched WebUI commit.");
    checkCheckout(root);
    try {
      git(root, ["merge-base", "--is-ancestor", "HEAD", revision]);
      git(root, ["-c", "submodule.recurse=false", "merge", "--ff-only", "--no-autostash", "--no-overwrite-ignore", revision]);
    } catch {
      throw new Error("WebUI cannot fast-forward safely. Check local commits, conflicts or files in the way, then retry.");
    }
    verifyProductionWebui(root, revision);
    return revision;
  } finally {
    git(root, ["update-ref", "-d", ref]);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const root = fileURLToPath(new URL("..", import.meta.url));
    if (process.argv[2] === "--verify") verifyProductionWebui(root, process.argv[3]);
    else console.log(updateProductionWebui(root));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
