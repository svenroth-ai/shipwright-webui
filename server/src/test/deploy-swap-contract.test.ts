/**
 * CI-gated regression guard: what `scripts/deploy-swap.mjs` + `deploy-procs.mjs`
 * must do, because nobody else can (iterate-2026-07-14-deploy-self-kill).
 *
 * Companion to deploy-detach.test.ts, which pins the CALLER's half of the same
 * contract (build, hand off, never kill). This file pins the SWAPPER's half: it is
 * the only process still alive after the server-kill tears down the embedded
 * terminal that started the deploy, so every step that must still happen — kill,
 * start, readiness, heal, verdict — has to happen HERE, and has to survive.
 *
 * Text assertions only (the .mjs is never imported), keeping scripts/ outside the
 * coverage / diff-cover scope like every other file there. See deploy-detach.test.ts
 * for why these guards live under server/src/test/ rather than next to the scripts.
 */

import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(path.resolve(here, "../../../"), "scripts");
const read = (f: string) => fs.readFileSync(path.join(scripts, f), "utf8");

const swap = read("deploy-swap.mjs"); // the deploy choreography
const procs = read("deploy-procs.mjs"); // process discovery + termination

describe("the managed daemon hand-off", () => {
  it("runs the deterministic restart and refusal scenarios at the script boundary", () => {
    const result = spawnSync(process.execPath, ["--test", path.join(scripts, "deploy-leadwright.test.mjs")], {
      encoding: "utf8",
      timeout: 20_000,
      windowsHide: true,
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
  });

  it("opts in only from the Windows launcher and correlates its final verdict", () => {
    const ps = read("start-server-production.ps1");
    expect(ps).toMatch(/Start-Process[^\r\n]+--restart-leadwright[^\r\n]+--deploy-id/);
    expect(ps).toContain("$s.deployId -eq $deployId");
    expect(read("start-server-production.sh")).not.toContain("--restart-leadwright");
    expect(ps.indexOf("tailscale-https.mjs")).toBeLessThan(ps.indexOf("$verdict.leadwright.state -eq 'failed'"));
  });
});

describe("the swapper owns every step that must outlive the caller", () => {
  it("kills the old listener", () => {
    expect(procs).toMatch(/taskkill|process\.kill/);
  });

  it("kills ONE process, never the tree (/T would kill the swapper itself)", () => {
    // The swapper is spawned by the caller, which — inside an embedded terminal —
    // is a descendant of the Hono server the swapper is about to kill. So the
    // swapper is a descendant of its own target: `taskkill /F /T` (what
    // dev-restart.js uses) would sweep the target's descendants and take the
    // swapper down with it, re-creating the outage from inside the fix.
    const treeKills = procs
      .split(/\r?\n/)
      // Comments name the footgun explicitly — only real code counts.
      .filter((l) => !/^\s*(\*|\/\/)/.test(l))
      .filter((l) => /taskkill/i.test(l) && /\/T\b/.test(l));
    expect(
      treeKills,
      "taskkill must target /PID only — a /T tree kill includes this very process",
    ).toEqual([]);
  });

  it("starts the fresh build detached", () => {
    expect(swap).toMatch(/dist[\\/]index\.js/);
    expect(swap, "the new server must outlive the swapper too").toMatch(/detached:\s*true/);
  });

  it("records the outcome durably, in EVERY path (the caller may be dead)", () => {
    expect(swap).toMatch(/deploy-status\.json/);
    // Including the unexpected: a throw after the kill would otherwise leave no
    // server AND no status — the failure mode that made the outage invisible.
    expect(swap, "main() must not be able to die without leaving a verdict").toMatch(
      /\.catch\(/,
    );
  });

  it("runs the post-restart ~/.claude.json heal (it sat in caller code that is dead by then)", () => {
    expect(swap).toMatch(/repair-claude-json\.mjs/);
  });

  it("heals only AFTER the readiness check (the clean window: old sessions dead, new ones not yet spawned)", () => {
    const swapLines = swap.split(/\r?\n/);
    const ready = swapLines.findIndex((l) => /await waitForServerUp\(/.test(l));
    const healed = swapLines.findIndex((l) => /^\s*heal\('post-restart'\)/.test(l));
    expect(ready, "expected a readiness poll in main()").toBeGreaterThanOrEqual(0);
    expect(healed, "expected a post-restart heal() in main()").toBeGreaterThanOrEqual(0);
    expect(
      healed,
      "the heal must run after the restart is confirmed — that is the window where " +
        "the old embedded `claude` writers are gone and a UI reload has not spawned " +
        "new ones; healing before it just races them again.",
    ).toBeGreaterThan(ready);
  });

  it("does not start a new server when the port never came free (old server beats no server)", () => {
    // If the kill did not land, starting anyway means EADDRINUSE and a machine with
    // NOTHING running. A stale old server is bad; no server at all is the outage.
    expect(procs).toMatch(/freed:\s*false/);
    expect(swap).toMatch(/if\s*\(!freed\)/);
  });

  it("readiness means OUR child owns the port — a surviving old listener is not success", () => {
    expect(procs).toMatch(/findListenerPids\(port\)\.includes\(String\(child\.pid\)\)/);
  });

  it("degrades readiness (never fails) where listeners cannot be observed (no lsof)", () => {
    // findListenerPids() returns [] both for "nothing is listening" and for "I
    // cannot see listeners". Without this fallback a POSIX host without lsof would
    // report every healthy deploy as failed. The pre-fix .sh had it; keep it.
    expect(procs).toMatch(/canDiscoverListeners\(/);
    expect(procs).toMatch(/process-alive/);
  });

  it("a log file it cannot open never blocks the server start", () => {
    // The log path is shared across instances, and a server launched the old way
    // holds it with restrictive sharing (EBUSY). Losing the log is a nuisance —
    // losing the SERVER over a log file would be this iterate's own bug, rebuilt.
    expect(swap).toMatch(/openServerLog/);
    expect(swap).toMatch(/'w',\s*'a'/);
  });

  it("scopes the tsx-watch sweep to the deploying repo, not the whole machine (iterate-2026-09-09-deploy-tsx-kill-scope)", () => {
    // findTsxServerPids() must be repo-scoped, not machine-wide — a bare `tsx`
    // + `src/index.ts` match (the pre-fix shape) also kills an unrelated
    // project's dev server and a sibling worktree's. repoRoot must reach it
    // from the one real call site.
    expect(procs).toMatch(/findTsxServerPids\(repoRoot(,\s*\w+)?\)/);
    expect(swap).toMatch(/repoRoot:\s*serverDir/);
    expect(
      procs,
      "an empty/missing repoRoot must fail CLOSED (return nothing), never fall back to the old machine-wide match",
    ).toMatch(/if\s*\(!repoRoot\)\s*return\s*\[\]/);
  });

  it("POSIX discovery uses `ps -A`, never `pgrep -a` (its -a flag is not portable)", () => {
    // pgrep's -a means "print the full command line" on Linux (procps) but
    // "include process ancestors" on macOS/BSD — feeding that through
    // unchanged leaves every parsed entry's command line empty on macOS, so
    // the repo-scope filter silently drops everything and the load-bearing
    // tsx-watch-PARENT sweep goes dark there. Caught by spec-reviewer before
    // this shipped; pin it so a future edit can't reintroduce it unnoticed.
    expect(procs).toMatch(/ps -Aww -o pid=,ppid=,args=/);
    // Comments legitimately name "pgrep -a" while explaining why it's gone —
    // only a live execSync/spawnSync call is the regression this guards.
    const pgrepCalls = procs
      .split(/\r?\n/)
      .filter((l) => !/^\s*(\*|\/\/)/.test(l))
      .filter((l) => /pgrep -a/.test(l));
    expect(pgrepCalls, "pgrep -a is not portable — see kill-targets.js for the full story").toEqual([]);
  });
});
