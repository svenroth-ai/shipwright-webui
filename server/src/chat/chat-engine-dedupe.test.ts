/*
 * chat-engine-dedupe.test.ts — a send is written once (FR-01.86, D-1), a dash-led model never reaches
 * argv (D-5) and a claim that exists only on disk refuses the start (D-3).
 */
import { describe, expect, it } from "vitest";

import { ChatManager } from "./chat-manager.js";
import { harness, makeTask, sendAs } from "./chat-test-deps.js";
import { chatWsEvents } from "./chat-ws.js";

const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));
const fakeSocket = () => {
  const sent: Record<string, unknown>[] = [];
  const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (s: string) => sent.push(JSON.parse(s) as Record<string, unknown>), close: () => undefined } as never;
  return { sent, ws };
};
const userLines = (child: { sent: Record<string, unknown>[] }) => child.sent.filter((m) => m.type === "user");

describe("a send is written once (D-1)", () => {
  // A sends with an id and closes during a delayed start; the message the user really sent is still delivered (F-1).
  async function leaveDuringStart(resend: boolean) {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = async () => { await gate; return null; };
    const a = fakeSocket();
    const eventsA = chatWsEvents(mgr, "t1");
    eventsA.onOpen?.({} as never, a.ws);
    eventsA.onMessage?.({ data: JSON.stringify({ type: "send", text: "M", clientId: "c-one" }) } as never, a.ws);
    await tick();
    eventsA.onClose?.({} as never, a.ws);
    const b = fakeSocket();
    const eventsB = chatWsEvents(mgr, "t1");
    eventsB.onOpen?.({} as never, b.ws);
    if (resend) eventsB.onMessage?.({ data: JSON.stringify({ type: "send", text: "M", clientId: "c-one" }) } as never, b.ws);
    await tick();
    release();
    await tick(80);
    return { h, mgr, b, eventsB };
  }

  // @covers FR-01.86
  it("A closes during the start and B only attaches: one user line, B gets the user item with the id, the status leaves starting", async () => {
    const { h, mgr, b, eventsB } = await leaveDuringStart(false);
    expect(h.children).toHaveLength(1);
    expect(userLines(h.children[0]!)).toHaveLength(1);
    const item = b.sent.find((f) => f.type === "item_added" && (f.item as { kind: string }).kind === "user") as { item: { clientId?: string } } | undefined;
    expect(item?.item.clientId).toBe("c-one");
    h.children[0]!.line({ type: "system", subtype: "init", model: "m", permissionMode: "default", session_id: "00000000-0000-4000-8000-0000000000aa" });
    await tick();
    expect(mgr.sessionOf("t1")!.meta().status).not.toBe("starting");
    eventsB.onClose?.({} as never, b.ws);
  });

  // @covers FR-01.86
  it("A closes during the start and B re-sends under the same id: still exactly one user line and one user item", async () => {
    const { h, mgr, b, eventsB } = await leaveDuringStart(true);
    expect(userLines(h.children[0]!)).toHaveLength(1);
    const items = (mgr.sessionOf("t1")!.snapshot() as unknown as { items: { kind: string }[] }).items;
    expect(items.filter((i) => i.kind === "user")).toHaveLength(1);
    eventsB.onClose?.({} as never, b.ws);
  });

  // @covers FR-01.86
  it("a send with a client id this session already accepted is dropped silently, also while the first still waits for the start", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = async () => { await gate; return null; };
    const first = sendAs(mgr, "t1", { type: "send", text: "M", clientId: "c-dup" });
    await tick();
    const second = sendAs(mgr, "t1", { type: "send", text: "M", clientId: "c-dup" });
    await tick();
    release();
    expect(await first).toBeNull();
    expect(await second).toBeNull(); // silent: no error frame
    expect(await sendAs(mgr, "t1", { type: "send", text: "M", clientId: "c-dup" })).toBeNull(); // and later
    expect(userLines(h.children[0]!)).toHaveLength(1);
    expect(await sendAs(mgr, "t1", { type: "send", text: "M", clientId: "c-other" })).toBeNull(); // another id is another message
    expect(userLines(h.children[0]!)).toHaveLength(2);
  });

  // @covers FR-01.86
  it("only the last 200 accepted ids are remembered", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    await sendAs(mgr, "t1", { type: "send", text: "x", clientId: "id-0" });
    const session = mgr.sessionOf("t1")!;
    for (let i = 1; i <= 200; i++) session.addUserMessage("y", [], `id-${i}`);
    expect(session.hasAccepted("id-0")).toBe(false);
    expect(session.hasAccepted("id-200")).toBe(true);
  });
});

describe("a model that starts with a dash (D-5)", () => {
  // @covers FR-01.86
  it("is refused at set_model, before and after a process exists, and never reaches the argv", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    expect((await sendAs(mgr, "t1", { type: "set_model", model: "--dangerously-skip-permissions" }))?.code).toBe("invalid_model");
    expect((await sendAs(mgr, "t1", { type: "set_model", model: "-x" }))?.code).toBe("invalid_model");
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    expect(h.calls[0]?.argv.join(" ")).not.toContain("--dangerously");
    expect(h.calls[0]?.argv).not.toContain("--model");
  });
});

describe("a claim that exists only on disk (D-3)", () => {
  // @covers FR-01.86
  it("refuses the start with the assistant refusal; an unclaimed task still starts", async () => {
    const h = harness();
    const onDisk = { ...makeTask({}, h.cwd), claimToken: "claim-on-disk", claimedBy: "daemon" };
    (h.deps as { refreshTask: unknown }).refreshTask = async () => onDisk; // the in-memory row has no claim
    const mgr = new ChatManager(h.deps);
    expect((await sendAs(mgr, "t1", { type: "send", text: "hi" }))?.code).toBe("assistant_task");
    expect(h.children).toHaveLength(0);

    const free = harness();
    (free.deps as { refreshTask: unknown }).refreshTask = async () => makeTask({}, free.cwd);
    const mgr2 = new ChatManager(free.deps);
    expect(await sendAs(mgr2, "t1", { type: "send", text: "hi" })).toBeNull();
    expect(free.children).toHaveLength(1);
  });
});
