/*
 * pty-kill-children.test.ts - killing a task's pty through `PtyManager.kill` ends a process that was started INSIDE the shell
 * (FR-01.86 unit 4, R-16f). The chat <-> terminal switch relies on it: a Claude (or anything else) running in the shell must not
 * survive the way to the chat. Real pty, real child; runs on Windows (ConPTY) and Linux. A missing pty binary fails the test in CI
 * (the CI variable is set) and skips it elsewhere.
 */
import { afterEach, describe, expect, it } from "vitest";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import { PtyManager, type PtyHandleApi } from "./pty-manager.js";
import { createNodePtySpawnFn } from "./routes.js";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const shell = process.platform === "win32" ? "cmd.exe" : "bash";

let dir = "";
let childPid = 0;
afterEach(async () => {
  if (childPid && alive(childPid)) {
    try { process.kill(childPid); } catch { /* best effort */ }
  }
  childPid = 0;
  if (dir) await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  dir = "";
});

describe("killing the pty ends the shell's children", () => {
  // @covers FR-01.86
  it("a long-running child started inside the shell is gone within 10 s of PtyManager.kill", async (ctx) => {
    let realSpawn: Awaited<ReturnType<typeof createNodePtySpawnFn>>;
    try {
      realSpawn = await createNodePtySpawnFn();
    } catch (err) {
      if (process.env.CI) throw new Error(`the pty binary is missing in CI: ${String(err)}`);
      return ctx.skip();
    }
    dir = await fsp.mkdtemp(path.join(os.tmpdir(), "view-kill-"));
    const pidFile = path.join(dir, "child.pid");
    const script = path.join(dir, "child.js");
    await fsp.writeFile(script, `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);\n`);
    let handle: (PtyHandleApi & { pid?: number }) | null = null;
    const mgr = new PtyManager({ spawn: (s, a, o) => { const h = realSpawn(s, a, o); handle = h as never; return h; }, idleTimeoutMs: 3_600_000 });
    mgr.spawn("t-kill", { cwd: dir, shell });
    expect(handle).not.toBeNull();
    (handle as unknown as PtyHandleApi).write(`node "${script}"\r`);

    const start = Date.now();
    while (!(await fsp.stat(pidFile).then(() => true, () => false))) {
      if (Date.now() - start > 15_000) throw new Error("the child never started");
      await sleep(100);
    }
    await sleep(100);
    childPid = Number((await fsp.readFile(pidFile, "utf8")).trim());
    expect(childPid).toBeGreaterThan(0);
    expect(alive(childPid)).toBe(true);

    await mgr.kill("t-kill");

    const killedAt = Date.now();
    while (alive(childPid) && Date.now() - killedAt < 10_000) await sleep(100);
    expect(alive(childPid), "the shell's child survived PtyManager.kill").toBe(false);
  }, 40_000);
});
