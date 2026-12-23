/*
 * chat-take-back.ws.test.ts — the answer to a take back reaches the asking socket only, the item change reaches every
 * page (FR-01.86, T-9). The real manager and socket events on an in-memory child.
 */
import { describe, expect, it } from "vitest";

import { initLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness } from "./chat-test-deps.js";
import { chatWsEvents } from "./chat-ws.js";

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

function page(mgr: ChatManager) {
  const sent: Record<string, unknown>[] = [];
  const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (s: string) => sent.push(JSON.parse(s) as Record<string, unknown>), close: () => undefined } as never;
  const events = chatWsEvents(mgr, "t1");
  events.onOpen?.({} as never, ws);
  return { sent, say: (f: unknown) => events.onMessage?.({ data: JSON.stringify(f) } as never, ws), close: () => events.onClose?.({} as never, ws) };
}
const of = (sent: Record<string, unknown>[], type: string) => sent.filter((f) => f.type === type);

describe("two pages", () => {
  // @covers FR-01.86
  it("only the page where Edit was pressed gets the hand-back; both see the message leave", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const a = page(mgr);
    const b = page(mgr);
    await tick();
    a.say({ type: "send", text: "first" });
    await tick();
    h.children[0]!.line(initLine());
    await tick();
    a.say({ type: "send", text: "second" });
    await tick();
    const id = (of(b.sent, "item_added").at(-1)!.item as { id: string }).id;
    a.say({ type: "take_back", id, action: "edit" });
    await tick();
    const request = h.children[0]!.sent.at(-1) as { request_id: string };
    h.children[0]!.line({ type: "control_response", response: { subtype: "success", request_id: request.request_id, response: { cancelled: true } } });
    await tick();
    expect(of(a.sent, "take_back")).toEqual([{ type: "take_back", id, result: "taken", handback: { text: "second", images: [], missingImages: 0 } }]);
    expect(of(b.sent, "take_back")).toEqual([]);
    a.say({ type: "take_back_done", id });
    await tick();
    for (const p of [a, b]) expect(of(p.sent, "item_updated").at(-1)).toMatchObject({ id, patch: { takenBack: "hidden", text: "" } });
    a.close();
    b.close();
  });
});
