/* The chat of a 2.0 change: mounted on the author's session, no chat client, messages go to `sw message`. */
import { describe, expect, it, vi } from "vitest";

import type { SwChangeDetail } from "../core/sw-change-reader.js";
import { harness, sendAs, TASK_UUID } from "./chat-test-deps.js";
import { centralPicturesDir } from "./chat-pictures.js";
import { ChatManager } from "./chat-manager.js";
import { markSwDelivered, messageText, swChatTask } from "./chat-sw.js";
import type { ChatItem } from "./chat-types.js";

const change = (over: Partial<SwChangeDetail> = {}) =>
  ({ schema_version: 1, id: "one", client: "claude", session_id: TASK_UUID, worktree: "/w/one", ...over }) as SwChangeDetail;


function chat(id: string, send = vi.fn(async (_p: string, _c: string, _t: string) => undefined)) {
  const h = harness();
  h.tasks.set(id, { ...h.tasks.get("t1")!, taskId: id });
  h.deps.swSend = send;
  const manager = new ChatManager(h.deps);
  const session = manager.attach(id, () => undefined).session;
  const bubbles = () => session.items.filter((i): i is Extract<ChatItem, { kind: "user" }> => i.kind === "user");
  return { h, manager, session, send, bubbles };
}

describe("what the chat knows a change as", () => {
  const ON = { SHIPWRIGHT_SW_TURN_RUNNER: "1" };
  const find = (over: Partial<SwChangeDetail>, env = ON, id = "sw:p:one") => {
    const project = { id: "p", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
    return swChatTask(id, () => project, { read: () => ({ change: change(over), error: null }) }, env);
  };

  it("is the author's session in the change's working copy", () => {
    expect(find({})).toMatchObject({ taskId: "sw:p:one", sessionUuid: TASK_UUID, cwd: "/w/one", runtime: "claude" });
  });

  it("is nothing before a session, without a working copy, for another client, or with the runner off", () => {
    expect(find({ session_id: null })).toBeUndefined();
    expect(find({ worktree: null })).toBeUndefined();
    expect(find({ client: "codex" })).toBeUndefined();
    expect(find({}, {} as typeof ON)).toBeUndefined();
    expect(find({}, ON, "t1")).toBeUndefined();
  });
});

describe("a message in the chat of a 2.0 change", () => {
  it("goes to sw message and shows as waiting, and no client is started", async () => {
    const { h, manager, send, bubbles } = chat("sw:p:one");
    await expect(sendAs(manager, "sw:p:one", { type: "send", text: " /clear the list ", clientId: "c-1" })).resolves.toBeNull();
    expect(send).toHaveBeenCalledWith("p", "one", "/clear the list");
    expect(bubbles()).toMatchObject([{ text: "/clear the list", queued: true, clientId: "c-1" }]);
    expect(h.calls).toHaveLength(0);
    await sendAs(manager, "sw:p:one", { type: "send", text: "/clear the list", clientId: "c-1" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("shows sw's refusal as it is and adds no bubble", async () => {
    const { manager, bubbles } = chat("sw:p:two", vi.fn(async () => { throw new Error("The change is closed for messages"); }));
    await expect(sendAs(manager, "sw:p:two", { type: "send", text: "late", clientId: "c-2" }))
      .resolves.toMatchObject({ code: "sw_refused", message: "The change is closed for messages" });
    expect(bubbles()).toEqual([]);
  });

  it("is marked delivered once turn-output reports it, not by an earlier message of the same words", async () => {
    const { manager, bubbles } = chat("sw:p:three");
    const earlier = { number: 2, step: "plan", kind: "operator_message" as const, text: "again" };
    await sendAs(manager, "sw:p:three", { type: "send", text: "first", clientId: "c-0" });
    markSwDelivered("sw:p:three", [earlier]);
    await sendAs(manager, "sw:p:three", { type: "send", text: "again", clientId: "c-3" });
    markSwDelivered("sw:p:three", [earlier]);
    expect(bubbles().at(-1)).toMatchObject({ queued: true });
    markSwDelivered("sw:p:three", [earlier, { ...earlier, number: 5 }]);
    expect(bubbles().at(-1)).toMatchObject({ text: "again", queued: false });
    expect(bubbles()[0]).toMatchObject({ queued: true });
  });

  it("stays waiting when the step that was running ends", async () => {
    const { manager, session, bubbles } = chat("sw:p:five");
    await sendAs(manager, "sw:p:five", { type: "send", text: "next turn", clientId: "c-5" });
    session.end("closed");
    session.revive("idle");
    expect(bubbles()).toMatchObject([{ queued: true }]);
  });

  it("carries pictures as the chat does: the stored file's path in the text", () => {
    expect(messageText("look", ["/p/a.png"])).toBe("look\n\n[Attached image: /p/a.png]");
    expect(messageText("", ["/p/a.png"])).toBe("[Attached image: /p/a.png]");
  });

  it("never starts a chat client on a change's session", async () => {
    const { h, manager } = chat("sw:p:four");
    await expect(manager.startFromServer("sw:p:four", "go")).rejects.toMatchObject({ code: "turn_running" });
    expect(h.calls).toHaveLength(0);
  });

  it("keeps the change's pictures in a folder of their own", () => {
    expect(centralPicturesDir({ taskId: "sw:p:one" })).toMatch(/sw_p_one$/);
  });
});
