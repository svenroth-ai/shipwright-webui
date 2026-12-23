/*
 * chat-take-back.delivery.test.ts — a hand-back is delivered once, what is kept as "Not sent" outlives the chat entry, and
 * a take back always gets one answer (FR-01.86, T-3, T-10). The real manager and socket events on an in-memory child.
 */
import { describe, expect, it } from "vitest";

import { initLine } from "./chat-fake-child.js";
import { handleClientFrame } from "./chat-frames.js";
import { ChatManager } from "./chat-manager.js";
import { life, setup } from "./chat-take-back.harness.js";
import { harness } from "./chat-test-deps.js";
import type { ChatItem, ChatServerFrame } from "./chat-types.js";
import { chatWsEvents } from "./chat-ws.js";

type Reply = Extract<ChatServerFrame, { type: "take_back" }>;
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

function page(mgr: ChatManager) {
  const sent: Record<string, unknown>[] = [];
  const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (s: string) => sent.push(JSON.parse(s) as Record<string, unknown>), close: () => undefined } as never;
  const events = chatWsEvents(mgr, "t1");
  events.onOpen?.({} as never, ws);
  return {
    sent,
    say: async (f: unknown) => { events.onMessage?.({ data: JSON.stringify(f) } as never, ws); await tick(); },
    close: () => events.onClose?.({} as never, ws),
    answers: () => sent.filter((f) => f.type === "take_back"),
    users: () => (sent.find((f) => f.type === "snapshot") as { items: ChatItem[] }).items.filter((i) => i.kind === "user"),
  };
}

/** Page `a` has a running turn, a waiting message and has asked for Edit; the CLI has not answered. */
async function asked() {
  const h = harness();
  const mgr = new ChatManager(h.deps);
  const a = page(mgr);
  await tick();
  await a.say({ type: "send", text: "first" });
  h.children[0]!.line(initLine());
  await tick();
  await a.say({ type: "send", text: "second" });
  const id = mgr.sessionOf("t1")!.items.filter((i) => i.kind === "user").at(-1)!.id;
  await a.say({ type: "take_back", id, action: "edit" });
  const requestId = (h.children[0]!.sent.at(-1) as { request_id: string }).request_id;
  const cancelled = async () => {
    h.children[0]!.line({ type: "control_response", response: { subtype: "success", request_id: requestId, response: { cancelled: true } } });
    await tick();
  };
  return { h, mgr, a, id, cancelled };
}

const restore = (id: string) => ({ type: "take_back", id, action: "edit" });

describe("a hand-back is delivered once", () => {
  // @covers FR-01.86
  it("two Restore frames of one page before its acknowledgement: the second is busy", async () => {
    const t = setup();
    const { id } = await t.queue("once");
    await t.act({ type: "take_back", id, action: "edit" });
    t.answer({ cancelled: true });
    await t.act({ type: "take_back", id, action: "edit" });
    expect(t.replies.map((r) => r.result)).toEqual(["taken", "busy"]);
    expect(t.replies.filter((r) => r.handback)).toHaveLength(1);
  });

  // @covers FR-01.86
  it("Restore from a second page is busy until the reserved socket is released", async () => {
    const t = setup();
    const { id } = await t.queue("one owner");
    await t.act({ type: "take_back", id, action: "edit" });
    t.answer({ cancelled: true });
    const other: Reply[] = [];
    const reply = (f: Reply) => void other.push(f);
    for (let i = 0; i < 2; i++) await handleClientFrame({ ...t.ctx, reply }, { type: "take_back", id, action: "edit" });
    expect(other.map((r) => r.result)).toEqual(["busy", "busy"]);
    t.s.msgs.takeBack.release(t.ctx.reply!);
    await handleClientFrame({ ...t.ctx, reply }, { type: "take_back", id, action: "edit" });
    expect(other.at(-1)).toMatchObject({ result: "taken", handback: { text: "one owner" } });
    expect(t.users()[0]!.takenBack).toBe("kept");
  });

  // @covers FR-01.86
  it("closing the reserved socket releases the reservation for another page", async () => {
    const { mgr, a, id, cancelled } = await asked();
    await cancelled();
    const b = page(mgr);
    await tick();
    await b.say(restore(id));
    expect(b.answers().at(-1)).toMatchObject({ result: "busy" });
    a.close();
    await b.say(restore(id));
    expect(b.answers().at(-1)).toMatchObject({ result: "taken", handback: { text: "second" } });
    b.close();
  });
});

describe("a kept message outlives the chat entry", () => {
  type Asked = Awaited<ReturnType<typeof asked>>;
  const ends: [string, (t: Asked) => void][] = [
    ["the process exits", (t) => t.h.children[0]!.emitExit(1)],
    ["the chat is ended for idleness", (t) => t.mgr.endTask("t1", "idle_timeout")],
  ];
  for (const [how, end] of ends) {
    describe(how, () => {
      // @covers FR-01.86
      it("a page that comes back sees Not sent and can restore it; once acknowledged it stays gone", async () => {
        const t = await asked();
        t.a.close();
        await t.cancelled();
        end(t);
        await tick();
        expect(t.mgr.sessionOf("t1")).toBeUndefined();
        const b = page(t.mgr);
        await tick();
        expect(b.users()).toEqual([expect.objectContaining({ id: t.id, text: "second", takenBack: "kept" })]);
        await b.say(restore(t.id));
        expect(b.answers()).toEqual([{ type: "take_back", id: t.id, result: "taken", handback: { text: "second", images: [], missingImages: 0 } }]);
        await b.say({ type: "take_back_done", id: t.id });
        b.close();
        t.mgr.endTask("t1", "idle_timeout");
        const c = page(t.mgr);
        await tick();
        expect(c.users().filter((i) => i.kind === "user" && i.takenBack === "kept")).toEqual([]);
        c.close();
      });
    });
  }
});

describe("a waiting message whose process exits with no page attached", () => {
  // @covers FR-01.86
  it("reads Not sent in the next chat entry and can be restored", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const a = page(mgr);
    await tick();
    await a.say({ type: "send", text: "first" });
    h.children[0]!.line(initLine());
    await tick();
    await a.say({ type: "send", text: "second" });
    h.children[0]!.line(life((h.children[0]!.sent.at(-1) as { uuid: string }).uuid, "queued"));
    await tick();
    a.close();
    h.children[0]!.emitExit(1);
    await tick();
    const b = page(mgr);
    await tick();
    const kept = b.users().filter((i) => i.kind === "user" && i.takenBack === "kept");
    expect(kept).toEqual([expect.objectContaining({ text: "second" })]);
    await b.say(restore(kept[0]!.id));
    expect(b.answers()).toMatchObject([{ result: "taken", handback: { text: "second" } }]);
    b.close();
  });
});

describe("a chat ended by the server while the CLI still starts the message", () => {
  // @covers FR-01.86
  it("shows it as sent in the next chat entry, not as Not sent", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const a = page(mgr);
    await tick();
    await a.say({ type: "send", text: "first" });
    h.children[0]!.line(initLine());
    await tick();
    await a.say({ type: "send", text: "second" });
    const uuid = (h.children[0]!.sent.at(-1) as { uuid: string }).uuid;
    h.children[0]!.line(life(uuid, "queued"));
    await tick();
    a.close();
    h.children[0]!.kill = () => true; // the exit comes later, as with a real process
    mgr.endTask("t1", "idle_timeout");
    h.children[0]!.line(life(uuid, "started"));
    await tick();
    h.children[0]!.emitExit(null, "SIGKILL");
    await tick();
    const b = page(mgr);
    await tick();
    expect(b.users().filter((i) => i.kind === "user" && i.takenBack !== undefined)).toEqual([]);
    b.close();
  });
});

describe("a take back for a chat that is gone", () => {
  // @covers FR-01.86
  it("is answered unavailable to the asker, never with an error frame", async () => {
    const { mgr, id, a } = await asked();
    const stale = mgr.sessionOf("t1")!;
    mgr.endTask("t1", "stopped");
    const replies: Reply[] = [];
    expect(await mgr.handle("t1", { type: "take_back", id, action: "remove" }, stale, (f) => void replies.push(f))).toBeNull();
    expect(replies).toEqual([{ type: "take_back", id, result: "unavailable" }]);
    expect((await mgr.handle("t1", { type: "take_back_done", id }, stale))?.code).toBe("session_ended");
    a.close();
  });
});
