/*
 * answer-route.live.test.ts — LIVE: the answer route answers a real
 * AskUserQuestion menu with one raw digit (assistant-sessions WU 11; the
 * spike's doubt review: "repeat the digit probe in the gated live test on the
 * CLI default model at the production PTY size").
 *
 * Gated: runs only with SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1 (`npm run
 * test:live` in server/), by a person, on a machine with an authenticated
 * `claude` CLI. Listed in scripts/live-test-manifest.ts; excluded from every
 * CI workflow (server/src/live-test-gate.test.ts checks both).
 *
 * What is real: the route (on a Hono app, no HTTP port needed), the pty
 * manager over node-pty with its headless mirror (the screen the route
 * reads), the claude executable with the CLI's default model, the
 * production pty size (120 x 30, what the start route spawns), and the real
 * transcript Claude Code writes under ~/.claude/projects. What is not: the
 * daemon token (a test-only string) and leadwright.json (a fixed state that
 * names the test assistant as the task's watcher).
 *
 * It also settles the contract's knownGap: if Claude Code does not journal
 * the AskUserQuestion tool_use before the answer, the test fails with that
 * finding, and every menu answer is refused menu_open until the route reads
 * the question from somewhere else.
 *
 * A fresh temp folder shows Claude Code's trust dialog first ("No, exit"
 * preselected); the TEST (not the route) accepts it with "1". The claude
 * process writes its transcript and login state in the real home, as any run
 * of claude does; everything else is temp and removed at the end.
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PtyManager } from "../../terminal/pty-manager.js";
import { createNodePtySpawnFn } from "../../terminal/routes.js";
import { SnapshotStore } from "../../terminal/snapshot-store.js";
import { resolveClaudeExecutable } from "../assistant-start/claude-launch.js";
import { fileAnswerAudit } from "./answer-audit.js";
import { fileAnswerItems } from "./answer-items.js";
import { registerAnswerRoutes } from "./answer-route.js";
import { readScreen } from "./answer-screen.js";
import { readTurn } from "./transcript-turn.js";

function liveTestsRequested(): boolean {
  return process.env.SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS === "1";
}
const TOKEN = "A".repeat(43); // test-only; never the real daemon.token
const TASK = "live-answer-task";
const WATCHER = "live-watcher";
const PROMPT =
  "Use the AskUserQuestion tool exactly once, with one single-choice question 'Pick a color' and the options Red, Green and Blue. " +
  "After my answer reply with only ANSWER=<the color> and nothing else. Use no other tool.";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, ms: number, probe: () => T | null | undefined): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = probe();
    if (v !== null && v !== undefined) return v;
    if (Date.now() > deadline) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await sleep(500);
  }
}

function findTranscript(uuid: string): string | null {
  const root = path.join(homedir(), ".claude", "projects");
  for (const sub of readdirSync(root)) {
    const p = path.join(root, sub, `${uuid}.jsonl`);
    try {
      readFileSync(p);
      return p;
    } catch {
      /* not in this folder */
    }
  }
  return null;
}

describe.skipIf(!liveTestsRequested())("LIVE: the answer route answers a real AskUserQuestion menu with one digit", () => {
  let dir: string;
  let ptyManager: PtyManager;
  const uuid = randomUUID();

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "wu11-live-"));
    const exe = resolveClaudeExecutable();
    if (!exe.ok) throw new Error(`live test needs the claude CLI: ${exe.reason}`);
    ptyManager = new PtyManager({ spawn: await createNodePtySpawnFn(), headlessMirrorEnabled: true, snapshotStore: new SnapshotStore(path.join(dir, "snapshots")), idleTimeoutMs: 10 * 60_000 });
    ptyManager.spawn(TASK, { cwd: dir, claude: { program: exe.file, args: ["--session-id", uuid, "--permission-mode", "default", PROMPT] } });
  }, 60_000);

  afterAll(async () => {
    try {
      await ptyManager?.kill(TASK);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  // @covers FR-01.10
  it("menu on screen, question pending in the transcript, one digit written, the answer lands", async () => {
    // Setup, not the route: accept the trust dialog of the fresh temp folder.
    const first = await until("the trust dialog or the menu", 90_000, () => {
      const k = readScreen(ptyManager.peekTerminalText(TASK)).kind;
      return k === "trust_dialog" || k === "menu" ? k : null;
    });
    if (first === "trust_dialog") ptyManager.write(TASK, "1", "server"); // setup, not operator typing (would trip the 30 s window)
    await until("the AskUserQuestion picker", 120_000, () => {
      const s = readScreen(ptyManager.peekTerminalText(TASK));
      return s.kind === "menu" && s.block !== null ? s : null;
    });
    const transcript = await until("the transcript file", 30_000, () => findTranscript(uuid));
    const turn = readTurn(transcript);
    expect(turn.ok && turn.pending, "knownGap: Claude Code did not journal the pending AskUserQuestion; every menu answer is refused menu_open").toBeTruthy();
    if (!turn.ok || turn.pending === null) return;

    const app = new Hono();
    registerAnswerRoutes(app, {
      store: { get: (id) => (id === TASK ? ({ taskId: TASK, sessionUuid: uuid, title: "live", state: "awaiting_external_start" } as never) : undefined) },
      ptyManager,
      leadsRoot: dir,
      readState: () => ({ ok: true, state: { schemaVersion: 1, assistants: { [WATCHER]: { name: "Live watcher", status: "active", stage: "acts" } as never }, watchedBy: { [TASK]: { assistant: WATCHER, setBy: "operator", at: new Date().toISOString() } } } }),
      verifyToken: (p) => (p === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" }),
      transcriptPath: async () => transcript,
      audit: fileAnswerAudit(dir),
      items: fileAnswerItems(dir),
      landTimeoutMs: 30_000,
    });
    const res = await app.request(`/api/external/tasks/${TASK}/answer`, {
      method: "POST",
      headers: { "x-leadwright-daemon-token": TOKEN, "content-type": "application/json" },
      body: JSON.stringify({ assistant: WATCHER, turnRef: turn.pending.toolUseId, answer: "Green" }),
    });
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body).toMatchObject({ kind: "menu", option: turn.pending.questions[0].options.indexOf("Green") + 1, landed: true });
    await until("ANSWER=Green in the transcript", 90_000, () => (readFileSync(transcript, "utf8").includes("ANSWER=Green") ? true : null));
  }, 400_000);
});
