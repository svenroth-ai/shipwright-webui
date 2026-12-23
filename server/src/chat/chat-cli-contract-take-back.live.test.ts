/*
 * chat-cli-contract-take-back.live.test.ts — LIVE: the part of the CLI contract that taking a waiting
 * message back rests on (FR-01.86). Sibling of chat-cli-contract.live.test.ts, with the same gate
 * (SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1, `npm run test:live` in server/) and the same rules: an empty
 * temp folder, harmless prompts, every permission request denied, never in CI.
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveClaudeExecutable } from "../external/assistant-start/claude-launch.js";
import { buildChatArgv } from "./chat-argv.js";
import { buildChatEnv, toSpawnEnv } from "./chat-env.js";
import { diagnostics, LiveChild, resultOf, type RequestHandler } from "./chat-live-harness.js";
import { encodeCancelAsyncMessage, encodeDeny, encodeInitialize, encodeUserMessage, type CliEvent } from "./chat-protocol.js";

function liveTestsRequested(): boolean {
  return process.env.SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS === "1";
}

const TURN_MS = 120_000;
const deny: RequestHandler = (r) => encodeDeny(r.requestId, "contract test: not expected");

describe.skipIf(!liveTestsRequested())("LIVE: the claude CLI announces a sent message and takes a waiting one back", () => {
  let work = "";
  let exe = "";

  beforeAll(() => {
    const found = resolveClaudeExecutable();
    if (!found.ok) throw new Error(`live test needs the claude CLI: ${found.reason}`);
    exe = found.file;
    work = realpathSync(mkdtempSync(path.join(os.tmpdir(), "chat-contract-tb-")));
  });

  afterAll(() => {
    // Best effort: on Windows the killed child can still hold the folder for a moment.
    try {
      if (work !== "") rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      /* the OS temp cleaner removes it later */
    }
  });

  /** A child with the engine's real argv, initialized as the engine does it. */
  async function start(title: string): Promise<LiveChild> {
    const task = { sessionUuid: randomUUID(), cwd: work, title, pluginDirs: [] };
    const child = new LiveChild(exe, buildChatArgv({ task, sessionExists: false, mode: "default", model: "haiku", extraAddDirs: [work] }), work, toSpawnEnv(buildChatEnv()));
    child.send(encodeInitialize("tb-init"));
    expect((await child.controlResponse("tb-init", 60_000)).ok, "the initialize request is answered").toBe(true);
    return child;
  }

  it("a stdin message with a uuid is announced by command_lifecycle and replayed with that uuid", async () => { // @covers FR-01.86
    const child = await start("chat contract own uuid");
    try {
      const own = randomUUID();
      const events = await child.turn("message with a uuid", encodeUserMessage("Reply with the single word ok and nothing else.", own), deny, undefined, TURN_MS);
      expect(resultOf(events).subtype).toBe("success");
      expect(events.flatMap((e) => (e.kind === "remote_command" && e.uuid === own ? [e.state] : [])), "command_lifecycle for our uuid").toEqual(expect.arrayContaining(["queued", "started"]));
      expect(events.some((e) => e.kind === "user_replay" && e.isReplay === true && e.uuid === own), "the replay carries our uuid").toBe(true);
      expect(diagnostics(child.events), "lines the parser does not know").toEqual([]);
    } finally {
      child.kill();
    }
  }, TURN_MS + 60_000);

  it("cancel_async_message takes a waiting message back and it never runs; a started one answers cancelled: false", async () => { // @covers FR-01.86
    const child = await start("chat contract take back");
    try {
      const [first, second] = [randomUUID(), randomUUID()];
      let asked = false;
      const events = await child.turn("running", encodeUserMessage("Write the numbers from 1 to 150, one per line, nothing else.", first), deny, (ev: CliEvent) => {
        if (asked || ev.kind !== "stream") return;
        asked = true;
        child.send(encodeUserMessage("Reply with exactly: NEVER-RUNS", second));
        child.send(encodeCancelAsyncMessage("tb-contract-1", second));
      }, TURN_MS);
      const cancelled = await child.controlResponse("tb-contract-1", 60_000);
      expect(cancelled.ok, cancelled.error ?? "").toBe(true);
      expect(cancelled.response?.cancelled).toBe(true);
      child.send(encodeCancelAsyncMessage("tb-contract-2", first));
      expect((await child.controlResponse("tb-contract-2", 60_000)).response?.cancelled).toBe(false);
      expect(events.some((e) => e.kind === "user_replay" && e.uuid === second), "the taken back message is never replayed").toBe(false);
      expect(diagnostics(child.events), "lines the parser does not know").toEqual([]);
    } finally {
      child.kill();
    }
  }, 2 * TURN_MS + 60_000);
});
