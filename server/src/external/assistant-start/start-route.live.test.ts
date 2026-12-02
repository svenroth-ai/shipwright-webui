/*
 * start-route.live.test.ts — LIVE: a real assistant task started through the
 * start route reaches "pty alive" (assistant-sessions WU 4A3, AS-1).
 *
 * Gated: runs only with SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1 (`npm run
 * test:live` in server/), by a person, on a machine with an authenticated
 * `claude` CLI. Listed in scripts/live-test-manifest.ts; excluded from every
 * CI workflow (server/src/live-test-gate.test.ts checks both).
 *
 * What is real: the HTTP server (a temp port), the route and its auth chain,
 * the task list (a temp sdk-sessions.json under the OS temp folder, real file
 * lock), the PtyManager over node-pty, and the claude executable and argv the
 * route builds. What is not: Leadwright. Its `task-launch-spec` answer is the
 * recorded reply of the unit fixtures (a real Leadwright checkout and the
 * operator's real leads folder are LW 4B's live proof), the daemon token is a
 * test-only string (the real daemon.token is never read), and the folder-trust
 * answer is stubbed because the real check reads the operator's ~/.claude.json.
 *
 * The claude process runs as the current OS user, so Claude Code itself keeps
 * its own state (login, a transcript folder for the temp working directory)
 * in the real home, exactly as for any other run of claude. The test writes
 * nothing of its own there: its leads folder, task list and plugin folder are
 * temp, and everything it makes is removed at the end.
 *
 * The first prompt overrides the fixture's `firstPromptLine` with a plain
 * "Say hello in one word. Do not use any tool." (no slash command, no plugin
 * needed), so the session answers and idles, or sits on a folder-trust dialog
 * (the temp folder is not trusted): both are "alive", which is all this test
 * proves. What the screen cues and the
 * transcript timing look like on a real CLI is recorded in the unit's carried
 * items, not asserted here.
 */
import { serve } from "@hono/node-server";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import type { AddressInfo } from "node:net";
import * as lockfile from "proper-lockfile";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { LeadwrightCliOutcome } from "../../core/leadwright-cli-client.js";
import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { orgWriteGuard } from "../../routes/org-write-guard.js";
import { PtyManager } from "../../terminal/pty-manager.js";
import { createNodePtySpawnFn } from "../../terminal/routes.js";
import { ASSISTANT, makeLeadsFixture, specReply, type LeadsFixture } from "./assistant-start.test-fixtures.js";
import { resolveClaudeExecutable } from "./claude-launch.js";
import { createLivenessRouter } from "./liveness-route.js";
import { createStartAuth } from "./start-auth.js";
import { createStartRouter } from "./start-route.js";
import path from "node:path";

function liveTestsRequested(): boolean {
  return process.env.SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS === "1";
}

const TEST_TOKEN = "L".repeat(43); // test-only; never the real daemon.token
const POLL_MS = 250;

describe.skipIf(!liveTestsRequested())("LIVE: a real assistant task started through the route reaches pty alive", () => {
  let fx: LeadsFixture;
  let server: ReturnType<typeof serve>;
  let ptyManager: PtyManager;
  let taskId = "";
  let base = "";
  const headers = { "x-leadwright-daemon-token": TEST_TOKEN };

  beforeAll(async () => {
    fx = makeLeadsFixture();
    const exe = resolveClaudeExecutable();
    if (!exe.ok) throw new Error(`live test needs the claude CLI: ${exe.reason}`);

    fs.mkdirSync(path.dirname(fx.sdkSessionsPath), { recursive: true });
    const store = new SdkSessionsStore(fx.sdkSessionsPath, {
      readFile: (p, e) => fsp.readFile(p, e as BufferEncoding),
      writeFile: (p, d) => fsp.writeFile(p, d),
      existsSync: (p) => fs.existsSync(p),
      mkdirSync: (p, o) => {
        fs.mkdirSync(p, o);
      },
      ensureFile: (p) => {
        if (!fs.existsSync(p)) fs.writeFileSync(p, "");
      },
      lock: async (p) => lockfile.lock(p, { retries: { retries: 5, minTimeout: 20 } }),
      rename: (from, to) => fsp.rename(from, to),
    });
    await store.load();
    const task = store.create({ title: "Live start proof", cwd: fx.workDir });
    store.patch(task.taskId, { claimedBy: ASSISTANT });
    await store.persist();
    taskId = task.taskId;

    ptyManager = new PtyManager({ spawn: await createNodePtySpawnFn(), idleTimeoutMs: 10 * 60_000 });
    const policy = resolveTrustedOrigins({});
    const auth = createStartAuth({
      verifyToken: (presented) => (presented === TEST_TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" }),
      browserGuards: [orgWriteGuard, createOperatorRouteGuard({ policy, audit: () => {} })],
    });
    const state = { ok: true as const, state: { schemaVersion: 1, assistants: { [ASSISTANT]: {} as never } } };
    const cfg = path.join(fx.leadsRoot, "daemon-config.json");
    const configDeps = { existsSync: (p: string) => path.resolve(p) === path.resolve(cfg), readFileSync: () => JSON.stringify({ leadsRoot: fx.leadsRoot, sdkSessionsPath: fx.sdkSessionsPath }) };
    const reply = specReply(fx, { taskId, firstPromptLine: "Say hello in one word. Do not use any tool.", allowedTools: ["Read"], env: { ...(specReply(fx).env as Record<string, string>), LEADWRIGHT_TASK_ID: taskId } });
    const jsonlExistsOnDisk = async () => false;
    const router = createStartRouter({
      store,
      ptyManager,
      auth,
      leadsRoot: fx.leadsRoot,
      leadwrightCheckoutRoot: fx.lwRoot,
      webuiCheckout: fx.webuiRoot,
      sdkSessionsPath: fx.sdkSessionsPath,
      readState: () => state,
      claudeExecutable: () => exe,
      jsonlExistsOnDisk,
      cliOptions: { configDeps },
      runCli: (async () => ({ kind: "ok", reply }) as LeadwrightCliOutcome) as never,
      checkContract: (async () => ({ kind: "ok", reply: { contractVersion: 1, ok: true } }) as LeadwrightCliOutcome) as never,
      folderTrust: () => ({ trusted: true, by: "live test (the real ~/.claude.json is not read)" }),
    });
    const liveness = createLivenessRouter({ store, ptyManager, auth, leadsRoot: fx.leadsRoot, readState: () => state, jsonlExistsOnDisk });
    const app = new Hono().route("/", router).route("/", liveness);
    server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    try {
      if (taskId !== "") await ptyManager?.kill(taskId);
    } finally {
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
      fx?.cleanup();
    }
  }, 60_000);

  const url = () => `${base}/api/external/tasks/${taskId}/start-in-terminal`;

  // @covers FR-01.71
  it("POST starts the task; the pty comes up, stays alive, and liveness says it runs", async () => {
    const res = await fetch(url(), { method: "POST", headers });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ started: true, taskId, assistant: ASSISTANT, caller: "daemon", mode: "start", stateSaved: true });

    const deadline = Date.now() + 15_000;
    while (ptyManager.get(taskId) === undefined && Date.now() < deadline) await new Promise((r) => setTimeout(r, POLL_MS));
    const meta = ptyManager.get(taskId);
    expect(meta, "no pty came up within 15 s").toBeDefined();
    expect(meta?.shell).toMatch(/claude/i);

    await new Promise((r) => setTimeout(r, 4_000)); // a process that dies on a bad argv exits within seconds
    expect(ptyManager.get(taskId), "the claude process exited after the start").toBeDefined();

    const live = (await (await fetch(url(), { headers })).json()) as { liveness: string };
    expect(["running", "waiting_for_you"]).toContain(live.liveness);
  }, 60_000);

  // @covers FR-01.71
  it("a second POST while it runs is refused: one process per task", async () => {
    const res = await fetch(url(), { method: "POST", headers });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("terminal_already_running");
  }, 30_000);

  // @covers FR-01.71
  it("after the pty is killed, liveness reports the session interrupted", async () => {
    await ptyManager.kill(taskId);
    const live = (await (await fetch(url(), { headers })).json()) as { liveness: string };
    expect(live.liveness).toBe("interrupted");
  }, 60_000);
});
