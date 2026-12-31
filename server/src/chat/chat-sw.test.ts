/* The chat of a 2.0 change: mounted on the author's session, no chat client, messages go to `sw message`. */
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { centralDataDir } from "../core/project-data-dir.js";
import type { SwChangeDetail } from "../core/sw-change-reader.js";
import { SwMessageUnknown } from "../core/sw-message.js";
import { harness, sendAs, TASK_UUID } from "./chat-test-deps.js";
import { centralPicturesDir } from "./chat-pictures.js";
import { ChatManager } from "./chat-manager.js";
import { createSwSend, markSwDelivered, messageText, swChatTask, swPastesDir } from "./chat-sw.js";
import type { ChatItem } from "./chat-types.js";

const change = (over: Partial<SwChangeDetail> = {}) =>
  ({ schema_version: 1, id: "one", client: "claude", session_id: TASK_UUID, worktree: "/w/one", ...over }) as SwChangeDetail;


function chat(id: string, send = vi.fn(async (_p: string, _c: string, _t: string) => undefined), held: string[] = []) {
  const h = harness();
  h.tasks.set(id, { ...h.tasks.get("t1")!, taskId: id });
  h.deps.swSend = { send, reported: async () => held };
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

  it("does not take an identical earlier message for the first one sent", async () => {
    const old = { number: 4, step: "plan", kind: "operator_message" as const, text: "go on" };
    // Seen by the page before anything was sent here, and held by turn-output at the send.
    markSwDelivered("sw:p:six", [old]);
    const seen = chat("sw:p:six");
    await sendAs(seen.manager, "sw:p:six", { type: "send", text: "go on", clientId: "c-6" });
    markSwDelivered("sw:p:six", [old]);
    expect(seen.bubbles()).toMatchObject([{ queued: true }]);
    // Never polled: the read at the send knows it.
    const unread = chat("sw:p:seven", undefined, ["4:go on"]);
    await sendAs(unread.manager, "sw:p:seven", { type: "send", text: "go on", clientId: "c-7" });
    markSwDelivered("sw:p:seven", [old]);
    expect(unread.bubbles()).toMatchObject([{ queued: true }]);
  });

  it("reaches sw once while a second frame with its id arrives, as after a dropped socket", async () => {
    let release = (): void => undefined;
    const send = vi.fn(() => new Promise<undefined>((r) => { release = () => r(undefined); }));
    const { manager, bubbles } = chat("sw:p:eight", send);
    const frame = { type: "send" as const, text: "once", clientId: "c-8" };
    const first = sendAs(manager, "sw:p:eight", frame);
    const second = sendAs(manager, "sw:p:eight", frame);
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    release();
    await expect(Promise.all([first, second])).resolves.toEqual([null, null]);
    await sendAs(manager, "sw:p:eight", frame);
    expect(send).toHaveBeenCalledTimes(1);
    expect(bubbles()).toHaveLength(1);
  });

  it("shows a cut-off send as given, says it is not known, and never hands it over again", async () => {
    const send = vi.fn(async () => { throw new SwMessageUnknown("timed out. It is not known whether the message was recorded."); });
    const { manager, session, bubbles } = chat("sw:p:nine", send);
    const frame = { type: "send" as const, text: "slow", clientId: "c-9" };
    await expect(sendAs(manager, "sw:p:nine", frame)).resolves.toBeNull();
    await sendAs(manager, "sw:p:nine", frame);
    expect(send).toHaveBeenCalledTimes(1);
    expect(bubbles()).toMatchObject([{ queued: true }]);
    expect(session.items.at(-1)).toMatchObject({ kind: "notice", text: expect.stringContaining("not known") });
  });

  it("may be sent again after a refusal", async () => {
    const send = vi.fn(async () => undefined).mockRejectedValueOnce(new Error("Commit pending changes"));
    const { manager, bubbles } = chat("sw:p:ten", send);
    const frame = { type: "send" as const, text: "again", clientId: "c-10" };
    await expect(sendAs(manager, "sw:p:ten", frame)).resolves.toMatchObject({ code: "sw_refused" });
    await expect(sendAs(manager, "sw:p:ten", frame)).resolves.toBeNull();
    expect(bubbles()).toHaveLength(1);
  });

  it("answers Stop with where a run is stopped", async () => {
    const { h, manager } = chat("sw:p:eleven");
    const request = { folder: h.cwd, session: null, prompt: "p", model: "m", permissions: { tools: "Read", allowed: [], denied: [] }, deadlineMs: 5_000, env: {} };
    const step = manager.runStep("sw:p:eleven", request as never, { env: { PATH: "x" } });
    await expect(sendAs(manager, "sw:p:eleven", { type: "stop" })).resolves.toMatchObject({ code: "sw_refused", message: expect.stringContaining('"Stop run"') });
    await step.stop();
  });

  it("stores a change's pictures under the server's data folder, also in a shared project", () => {
    const dir = swPastesDir("sw:p:one", () => ({ id: "p", path: "/w", shared: true, settings: { shipwrightVersion: "2.0" as const } }));
    expect(dir).toBe(path.join(centralDataDir({ id: "p", path: "/w" } as never), "pastes"));
    expect(dir).not.toContain(path.join("/w", ".shipwright-webui"));
  });

  it("is handed to sw in the change's working copy, the text on standard input only", async () => {
    const send = vi.fn(async () => "Message recorded");
    const project = { id: "p", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
    const sw = createSwSend(() => project, send, async () => [{ number: 2, step: "plan", kind: "operator_message", text: "hi" }]);
    await sw.send("p", "one", "hi");
    expect(send).toHaveBeenCalledWith("/p", "one", "hi");
    await expect(sw.reported("p", "one")).resolves.toEqual(["2:hi"]);
    await expect(createSwSend(() => undefined, send).send("p", "one", "hi")).rejects.toThrow("No Shipwright 2.0 project");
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
