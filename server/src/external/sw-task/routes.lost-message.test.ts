/*
 * A message whose outcome stayed unknown, and the two routes to its loop: the chat's status read of the task router,
 * then the fresh read of the one way a change goes on (external/sw-start/continue-change.ts).
 */
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";

import { createSwSend, handleSwSend } from "../../chat/chat-sw.js";
import { SwMessageUnknown } from "../../core/sw-message.js";
import { createSwContinue } from "../sw-start/continue-change.js";
import { createSwTaskRouter } from "./routes.js";

const ID = "sw:p1:invented-change";
const messageId = "cd".repeat(16);
const project = { id: "p1", name: "p1", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
const change = { schema_version: 1, id: "invented-change", intent: "Invented", next_step: "plan", reason: null, stop: null, open_decisions: null, delivery: null, unavailable: null };

describe("a message of unknown outcome and the chat of a 2.0 change", () => {
  it.each([
    ["still lists it", [{ message_id: messageId }], 1],
    ["no longer lists it: a turn took it", [], 0],
  ])("starts the loop for the read that lists it, where the fresh read %s", async (_name, fresh, starts) => {
    const spawn = vi.fn(async (command: string) => ({
      stdout: command === "git" ? "worktree /p/w\nbranch refs/heads/change/invented-change\n" : JSON.stringify({ ...change, run_active: false, waiting_messages: fresh }),
      stderr: "",
      code: 0,
    }));
    const startRun = vi.fn(async () => ({ error: null }));
    const follow = createSwContinue({ changes: { expire: vi.fn(), replace: vi.fn() }, adder: { add: vi.fn() }, spawn: spawn as never, startRun, dataDir: tmpdir() });
    const woke = vi.spyOn(follow, "wake");
    const sw = createSwSend(() => project, async () => { throw new SwMessageUnknown("timed out.", messageId); }, follow);
    const session = { msgs: { accepted: new Set() }, add: () => undefined, addNotice: () => undefined };
    await handleSwSend(ID, session as never, { type: "send", text: "go", clientId: `c-${starts}` }, { send: sw, imageOk: () => true });

    const read = (run_active: boolean) =>
      createSwTaskRouter({
        getProjectById: () => project,
        status: { read: () => ({ status: { schema_version: 1, changes: [change] }, error: null }) },
        changes: { expire: () => {}, replace: () => {}, read: () => ({ change: { ...change, run_active, waiting_messages: [{ message_id: messageId }] }, error: null }) },
        turns: { read: () => ({ entries: [], error: null }), forget: () => {} },
        dataDir: tmpdir(),
        hasEntry: () => true,
      }).request(`/api/external/tasks/${ID}/sw-chat`);
    await read(true);
    expect(woke).not.toHaveBeenCalled();
    await read(false);
    await woke.mock.results[0]!.value;
    expect(woke).toHaveBeenCalledTimes(1);
    expect(startRun).toHaveBeenCalledTimes(starts);
  });
});
