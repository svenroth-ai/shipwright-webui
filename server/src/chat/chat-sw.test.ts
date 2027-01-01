/* The chat of a 2.0 change: mounted on the author's session, no chat client, messages go to `sw message`. */
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { centralDataDir } from "../core/project-data-dir.js";
import type { SwChangeDetail } from "../core/sw-change-reader.js";
import { swMessageKey, SwMessageUnknown } from "../core/sw-message.js";
import { harness, sendAs, TASK_UUID } from "./chat-test-deps.js";
import { centralPicturesDir } from "./chat-pictures.js";
import { ChatManager } from "./chat-manager.js";
import { createSwSend, markSwDelivered, messageText, startSwLost, swChatTask, swPastesDir, swRoomSizes } from "./chat-sw.js";
import type { ChatItem } from "./chat-types.js";

const change = (over: Partial<SwChangeDetail> = {}) =>
  ({ schema_version: 1, id: "one", client: "claude", session_id: TASK_UUID, worktree: "/w/one", ...over }) as SwChangeDetail;


/** The identifier `sw message` returns, one per call. */
const ids = () => {
  let n = 0;
  return vi.fn(async (_p: string, _c: string, _t: string): Promise<string | null> => String(++n).padStart(32, "0"));
};
const named = (n: number) => ({ number: n, step: "plan", kind: "operator_message" as const, messageId: String(n).padStart(32, "0") });

function chat(id: string, send = ids()) {
  const h = harness();
  h.tasks.set(id, { ...h.tasks.get("t1")!, taskId: id });
  h.deps.swSend = { send };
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
    expect(find({}, { SHIPWRIGHT_SW_TURN_RUNNER: "0" })).toBeUndefined();
    expect(find({}, {} as typeof ON)).toMatchObject({ sessionUuid: TASK_UUID }); // on without the setting
    expect(find({}, ON, "t1")).toBeUndefined();
  });
});

describe("a message in the chat of a 2.0 change", () => {
  it("goes to sw message and shows as waiting, and no client is started", async () => {
    const { h, manager, send, bubbles } = chat("sw:p:one");
    await expect(sendAs(manager, "sw:p:one", { type: "send", text: " /clear the list ", clientId: "c-1" })).resolves.toBeNull();
    expect(send).toHaveBeenCalledWith("p", "one", "/clear the list", swMessageKey("sw:p:one", "c-1"));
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

  it("is delivered when the turn output names its identifier, never by its words", async () => {
    const { manager, bubbles } = chat("sw:p:three");
    await sendAs(manager, "sw:p:three", { type: "send", text: "again", clientId: "c-a" });
    await sendAs(manager, "sw:p:three", { type: "send", text: "again", clientId: "c-b" });
    markSwDelivered("sw:p:three", [{ ...named(7), text: "again" }]);
    expect(bubbles().map((b) => b.queued)).toEqual([true, true]);
    markSwDelivered("sw:p:three", [{ ...named(2), text: "other words" }]);
    expect(bubbles().map((b) => b.queued)).toEqual([true, false]);
    expect(bubbles().map((b) => b.id)).toEqual([`sw-message-${named(1).messageId}`, `sw-message-${named(2).messageId}`]);
  });

  it("shows no waiting mark where sw names no identifier", async () => {
    const { manager, bubbles } = chat("sw:p:noid", vi.fn(async () => null));
    await sendAs(manager, "sw:p:noid", { type: "send", text: "old core", clientId: "c-n" });
    expect(bubbles()).toMatchObject([{ text: "old core", queued: false }]);
  });

  it("holds a bounded number of changes, sends and waiting messages", async () => {
    const { manager } = chat("sw:p:many");
    for (let i = 0; i < 205; i++) await sendAs(manager, "sw:p:many", { type: "send", text: "m", clientId: `c-${i}` });
    expect(swRoomSizes("sw:p:many")).toMatchObject({ sent: 200, waiting: 200 });
    for (let i = 0; i < 60; i++) {
      const id = `sw:p:bound${i}`;
      await sendAs(chat(id).manager, id, { type: "send", text: "m", clientId: "c" });
    }
    expect(swRoomSizes("sw:p:many")).toEqual({ changes: 50, sent: 0, waiting: 0 });
  });

  it("stays waiting when the step that was running ends", async () => {
    const { manager, session, bubbles } = chat("sw:p:five");
    await sendAs(manager, "sw:p:five", { type: "send", text: "next turn", clientId: "c-5" });
    session.end("closed");
    session.revive("idle");
    expect(bubbles()).toMatchObject([{ queued: true }]);
  });

  it("reaches sw once while a second frame with its id arrives, as after a dropped socket", async () => {
    let release = (): void => undefined;
    const send = vi.fn((_p: string, _c: string, _t: string) => new Promise<string | null>((r) => { release = () => r(named(1).messageId); }));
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
    const send = vi.fn(async (): Promise<string> => { throw new SwMessageUnknown("timed out. It is not known whether the message was recorded."); });
    const { manager, session, bubbles } = chat("sw:p:nine", send);
    const frame = { type: "send" as const, text: "slow", clientId: "c-9" };
    await expect(sendAs(manager, "sw:p:nine", frame)).resolves.toBeNull();
    await sendAs(manager, "sw:p:nine", frame);
    expect(send).toHaveBeenCalledTimes(1);
    expect(bubbles()).toMatchObject([{ queued: false }]);
    expect(session.items.at(-1)).toMatchObject({ kind: "notice", text: expect.stringContaining("not known") });
  });

  it("shows a send whose repeats were cut off too under its identifier, not yet waiting, until the turn output names it", async () => {
    const { messageId } = named(4);
    const send = vi.fn(async (): Promise<string> => { throw new SwMessageUnknown("timed out.", messageId); });
    const { manager, session, bubbles } = chat("sw:p:lost-id", send);
    const frame = { type: "send" as const, text: "slow", clientId: "c-id" };
    await expect(sendAs(manager, "sw:p:lost-id", frame)).resolves.toBeNull();
    await sendAs(manager, "sw:p:lost-id", frame);
    expect(send).toHaveBeenCalledTimes(1);
    expect(bubbles()).toMatchObject([{ id: `sw-message-${messageId}`, queued: false }]);
    expect(session.items.at(-1)).toMatchObject({ kind: "notice", level: "warn", text: expect.stringContaining("not known") });
    expect(swRoomSizes("sw:p:lost-id")).toMatchObject({ waiting: 1 });
    markSwDelivered("sw:p:lost-id", [{ ...named(4), text: "slow" }]);
    expect(swRoomSizes("sw:p:lost-id")).toMatchObject({ waiting: 0 });
  });

  it("may be sent again after a refusal", async () => {
    const send = ids().mockRejectedValueOnce(new Error("Commit pending changes"));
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
    await expect(sendAs(manager, "sw:p:eleven", { type: "stop" })).resolves.toMatchObject({ code: "sw_refused", message: expect.stringContaining('"Stop run after this step"') });
    await step.stop();
  });

  it("stores a change's pictures under the server's data folder, also in a shared project", () => {
    const dir = swPastesDir("sw:p:one", () => ({ id: "p", path: "/w", shared: true, settings: { shipwrightVersion: "2.0" as const } }));
    expect(dir).toBe(path.join(centralDataDir({ id: "p", path: "/w" } as never), "pastes"));
    expect(dir).not.toContain(path.join("/w", ".shipwright-webui"));
  });

  it("is handed to sw in the change's working copy, the text on standard input only", async () => {
    const send = vi.fn(async () => named(1).messageId);
    const project = { id: "p", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
    await expect(createSwSend(() => project, send).send("p", "one", "hi")).resolves.toBe(named(1).messageId);
    expect(send).toHaveBeenCalledWith("/p", "one", "hi");
    await createSwSend(() => project, send).send("p", "one", "hi", "ab".repeat(16));
    expect(send).toHaveBeenLastCalledWith("/p", "one", "hi", undefined, "ab".repeat(16));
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

describe("a message to a change no run works on", () => {
  const withFollow = (id: string, send: ReturnType<typeof ids> | ReturnType<typeof vi.fn>) => {
    const wake = vi.fn(async () => undefined);
    const built = chat(id, send as ReturnType<typeof ids>);
    built.h.deps.swSend = { send: send as ReturnType<typeof ids>, wake };
    return { ...built, wake };
  };

  it("starts the loop once the message is given, once per client id", async () => {
    const { manager, wake } = withFollow("sw:p:wake", ids());
    const frame = { type: "send" as const, text: "go", clientId: "c-w" };
    await sendAs(manager, "sw:p:wake", frame);
    await sendAs(manager, "sw:p:wake", frame);
    expect(wake.mock.calls).toEqual([["p", "wake", [named(1).messageId]]]);
  });

  it("starts nothing for a refused message or one of which nothing is known", async () => {
    const refused = withFollow("sw:p:wake-no", vi.fn(async () => { throw new Error("closed"); }));
    await sendAs(refused.manager, "sw:p:wake-no", { type: "send", text: "x", clientId: "c" });
    const lost = withFollow("sw:p:wake-lost", vi.fn(async () => { throw new SwMessageUnknown("timed out."); }));
    await sendAs(lost.manager, "sw:p:wake-lost", { type: "send", text: "x", clientId: "c" });
    expect([refused.wake.mock.calls.length, lost.wake.mock.calls.length]).toEqual([0, 0]);
  });

  it("says in the chat that the run could not be started", async () => {
    const built = withFollow("sw:p:nowake", ids());
    built.wake.mockRejectedValueOnce(new Error("The status command failed."));
    await sendAs(built.manager, "sw:p:nowake", { type: "send", text: "go", clientId: "c" });
    await vi.waitFor(() => expect(built.session.items.at(-1)).toMatchObject({ kind: "notice", level: "warn", text: expect.stringContaining("could not be started. The status command failed.") }));
  });
});

describe("the identifier given to sw, and a send whose outcome stayed unknown", () => {
  const { messageId } = named(5);
  const listed = (run_active: boolean | null) => ({ run_active, waiting_messages: [{ message_id: messageId, time: "2027-01-01T00:00:00Z" }] });
  const lost = (id: string) => {
    const wake = vi.fn(async () => undefined);
    const built = chat(id);
    const send = vi.fn(async (): Promise<string> => { throw new SwMessageUnknown("timed out.", messageId); });
    built.h.deps.swSend = { send, wake };
    return { ...built, wake, send };
  };

  it("is made from the chat's client id, so a restarted server resends under the same one", async () => {
    const first = chat("sw:p:restart");
    await sendAs(first.manager, "sw:p:restart", { type: "send", text: "go", clientId: "c-r" });
    vi.resetModules();
    const { swMessageKey: after } = await import("../core/sw-message.js");
    expect(first.send.mock.calls[0]).toEqual(["p", "restart", "go", after("sw:p:restart", "c-r")]);
  });

  it("is left to sw where the chat gives no client id", async () => {
    const built = chat("sw:p:noclient");
    await sendAs(built.manager, "sw:p:noclient", { type: "send", text: "go" });
    expect(built.send.mock.calls[0]).toEqual(["p", "noclient", "go"]);
  });

  it("starts the loop once the status lists its identifier and no run works, once", async () => {
    const { manager, wake } = lost("sw:p:late");
    await sendAs(manager, "sw:p:late", { type: "send", text: "go", clientId: "c" });
    startSwLost("sw:p:late", { run_active: false, waiting_messages: [] });
    startSwLost("sw:p:late", { run_active: false, waiting_messages: [{ message_id: named(6).messageId }] });
    startSwLost("sw:p:late", listed(true));
    startSwLost("sw:p:late", listed(null));
    expect(wake).not.toHaveBeenCalled();
    startSwLost("sw:p:late", listed(false));
    startSwLost("sw:p:late", listed(false));
    expect(wake.mock.calls).toEqual([["p", "late", [messageId]]]);
  });

  it("starts one loop for two unknown messages listed by one status read", async () => {
    const first = named(5).messageId;
    const second = named(6).messageId;
    const send = vi.fn(async (): Promise<string> => { throw new SwMessageUnknown("timed out.", first); })
      .mockImplementationOnce(async () => { throw new SwMessageUnknown("timed out.", second); });
    const wake = vi.fn(async () => undefined);
    const built = chat("sw:p:two-lost");
    built.h.deps.swSend = { send, wake };
    await sendAs(built.manager, "sw:p:two-lost", { type: "send", text: "one", clientId: "c-1" });
    await sendAs(built.manager, "sw:p:two-lost", { type: "send", text: "two", clientId: "c-2" });
    startSwLost("sw:p:two-lost", { run_active: false, waiting_messages: [{ message_id: second }, { message_id: first }] });
    startSwLost("sw:p:two-lost", { run_active: false, waiting_messages: [{ message_id: second }, { message_id: first }] });
    expect(wake.mock.calls).toEqual([["p", "two-lost", [second, first]]]);
  });

  it("starts nothing for one a turn took before the status listed it", async () => {
    const { manager, wake } = lost("sw:p:taken");
    await sendAs(manager, "sw:p:taken", { type: "send", text: "go", clientId: "c" });
    markSwDelivered("sw:p:taken", [{ ...named(5), text: "go" }]);
    startSwLost("sw:p:taken", listed(false));
    expect(wake).not.toHaveBeenCalled();
  });

  it("says in the chat that the late start failed", async () => {
    const { manager, session, wake } = lost("sw:p:latefail");
    wake.mockRejectedValueOnce(new Error("No python."));
    await sendAs(manager, "sw:p:latefail", { type: "send", text: "go", clientId: "c" });
    startSwLost("sw:p:latefail", listed(false));
    await vi.waitFor(() => expect(session.items.at(-1)).toMatchObject({ kind: "notice", text: expect.stringContaining("could not be started. No python.") }));
  });
});
