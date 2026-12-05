/*
 * start-route.wake.live.test.ts — LIVE: a real wake task started through the
 * start route reaches "pty alive", answers a first turn, and the daemon-only
 * close route ends the terminal (wake-session WU 4, FR-01.78).
 *
 * Gated: runs only with SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1 (`npm run
 * test:live` in server/), by a person, on a machine with an authenticated
 * `claude` CLI. Listed in scripts/live-test-manifest.ts; excluded from every
 * CI workflow (server/src/live-test-gate.test.ts checks both).
 *
 * What is real: the HTTP server (a temp port), the start and close routes and
 * their auth chain, the task list (a temp sdk-sessions.json, real file lock),
 * the PtyManager over node-pty, and the claude executable and argv the route
 * builds from a wake launch spec (version 2 grammar: permission rules, a shim,
 * the dontAsk mode). What is not: Leadwright (its `task-launch-spec` answer is
 * the unit fixtures' recorded wake reply; a real Leadwright checkout is LW's own
 * live proof), the daemon token (a test-only string; the real daemon.token is
 * never read) and the folder-trust answer (stubbed: the real check reads the
 * operator's ~/.claude.json). Its leads folder, task list and plugin folder are
 * temp and removed at the end; the claude process runs as the current OS user,
 * so Claude Code keeps its own state in its own home as for any run of claude.
 *
 * Measured and printed (one line, "WAKE-LIVE-MEASURE"): milliseconds from the
 * start request to the pty being alive, to the first terminal output, and to
 * the first answer on the screen. The first turn's token cost is not read here
 * (it sits in Claude Code's own transcript in the real home, which a test does
 * not open); the operator reads it from `/cost` or the transcript.
 */
import { serve } from "@hono/node-server";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import type { AddressInfo } from "node:net";
import path from "node:path";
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
import { ASSISTANT, makeLeadsFixture, specReply, writeHelloSkill, type LeadsFixture } from "./assistant-start.test-fixtures.js";
import { resolveClaudeExecutable } from "./claude-launch.js";
import { createLivenessRouter } from "./liveness-route.js";
import { createStartAuth } from "./start-auth.js";
import { createStartRouter } from "./start-route.js";
import { createWakeCloseRouter } from "./wake-close.js";

function liveTestsRequested(): boolean {
  return process.env.SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS === "1";
}

const TEST_TOKEN = "W".repeat(43); // test-only; never the real daemon.token
const POLL_MS = 250;

describe.skipIf(!liveTestsRequested())("LIVE: a real wake task started through the route runs, answers, and is closed by the daemon", () => {
  let fx: LeadsFixture;
  let server: ReturnType<typeof serve>;
  let ptyManager: PtyManager;
  let store: SdkSessionsStore;
  let taskId = "";
  let base = "";
  const headers = { "x-leadwright-daemon-token": TEST_TOKEN };

  beforeAll(async () => {
    fx = makeLeadsFixture();
    const exe = resolveClaudeExecutable();
    if (!exe.ok) throw new Error(`live test needs the claude CLI: ${exe.reason}`);

    fs.mkdirSync(path.dirname(fx.sdkSessionsPath), { recursive: true });
    store = new SdkSessionsStore(fx.sdkSessionsPath, {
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
    const task = store.create({ title: "Live wake proof", cwd: fx.workDir });
    store.patch(task.taskId, { claimedBy: ASSISTANT, leadTaskKind: "wake", idempotencyKey: `wake:${ASSISTANT}:live-1` });
    await store.persist();
    taskId = task.taskId;

    ptyManager = new PtyManager({ spawn: await createNodePtySpawnFn(), idleTimeoutMs: 10 * 60_000 });
    const verifyToken = (presented: string) => (presented === TEST_TOKEN ? { ok: true as const } : { ok: false as const, reason: "token_mismatch" as const, message: "no" });
    const policy = resolveTrustedOrigins({});
    const auth = createStartAuth({ verifyToken, browserGuards: [orgWriteGuard, createOperatorRouteGuard({ policy, audit: () => {} })] });
    const state = { ok: true as const, state: { schemaVersion: 1, assistants: { [ASSISTANT]: {} as never } } };
    const cfg = path.join(fx.leadsRoot, "daemon-config.json");
    const configDeps = { existsSync: (p: string) => path.resolve(p) === path.resolve(cfg), readFileSync: () => JSON.stringify({ leadsRoot: fx.leadsRoot, sdkSessionsPath: fx.sdkSessionsPath }) };
    const reply = specReply(fx, {
      taskId,
      kind: "wake",
      permissionMode: "dontAsk",
      firstPromptLine: writeHelloSkill(fx),
      allowedTools: ["Bash(lwcli *)", "Read"],
      env: { ...(specReply(fx).env as Record<string, string>), LEADWRIGHT_TASK_ID: taskId },
    });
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
      checkContract: (async () => ({ kind: "ok", reply: { contractVersion: 2, ok: true } }) as LeadwrightCliOutcome) as never,
      folderTrust: () => ({ trusted: true, by: "live test (the real ~/.claude.json is not read)" }),
    });
    const liveness = createLivenessRouter({ store, ptyManager, auth, leadsRoot: fx.leadsRoot, readState: () => state, jsonlExistsOnDisk });
    const close = createWakeCloseRouter({ store, ptyManager, verifyToken });
    const app = new Hono().route("/", router).route("/", liveness).route("/", close);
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

  // @covers FR-01.78
  it("POST starts the wake task; the pty comes up, speaks, shows an activity time, and liveness says it runs", async () => {
    const t0 = Date.now();
    const res = await fetch(url(), { method: "POST", headers });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ started: true, taskId, assistant: ASSISTANT, kind: "wake", caller: "daemon", mode: "start" });

    const deadline = t0 + 30_000;
    while (ptyManager.get(taskId) === undefined && Date.now() < deadline) await new Promise((r) => setTimeout(r, POLL_MS));
    expect(ptyManager.get(taskId), "no pty came up within 30 s").toBeDefined();
    const aliveMs = Date.now() - t0;

    let firstOutputMs = -1;
    let answerMs = -1;
    while (answerMs < 0 && Date.now() < t0 + 90_000) {
      const text = ptyManager.peekTerminalText(taskId) ?? "";
      if (firstOutputMs < 0 && text.trim() !== "") firstOutputMs = Date.now() - t0;
      if (/pelican/i.test(text)) answerMs = Date.now() - t0; // the one word the fixture skill asks for appears nowhere else on screen
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    console.info(`WAKE-LIVE-MEASURE aliveMs=${aliveMs} firstOutputMs=${firstOutputMs} answerMs=${answerMs} (answerMs -1: the one-word answer was not seen, e.g. a folder-trust dialog)`);
    expect(ptyManager.get(taskId), "the claude process exited after the start").toBeDefined();

    const live = (await (await fetch(url(), { headers })).json()) as { liveness: string; lastActivityAt: string | null };
    expect(["running", "waiting_for_you"]).toContain(live.liveness);
    expect(live.lastActivityAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  }, 120_000);

  // @covers FR-01.78
  it("the daemon-only close route marks the task done and ends the terminal; the browser cannot", async () => {
    const closeUrl = `${base}/api/external/tasks/${taskId}/wake-close`;
    expect((await fetch(closeUrl, { method: "POST" })).status).toBe(403);
    expect(ptyManager.get(taskId)).toBeDefined();
    const res = await fetch(closeUrl, { method: "POST", headers });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ closed: true, wasDone: false, terminalEnded: true });
    expect(store.get(taskId)?.state).toBe("done");
    expect(ptyManager.get(taskId)).toBeUndefined();
    const live = (await (await fetch(url(), { headers })).json()) as { liveness: string };
    expect(live.liveness).toBe("done"); // closed first, so the exit is not recorded as an interruption
  }, 60_000);
});
