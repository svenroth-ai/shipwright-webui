/*
 * chat-take-back.process-end.test.ts — a message that still waits when the process ends never ran (FR-01.86): a CLI that
 * names our uuids keeps it as "Not sent"; without such a CLI, and for a phone message, nothing changes.
 */
import { describe, expect, it } from "vitest";

import { initLine } from "./chat-fake-child.js";
import { handleClientFrame } from "./chat-frames.js";
import { life, replayOf, setup } from "./chat-take-back.harness.js";
import type { KeptMessages } from "./chat-take-back.js";
import type { ChatServerFrame } from "./chat-types.js";

type Reply = Extract<ChatServerFrame, { type: "take_back" }>;

describe("the process ends while a message waits", () => {
  // @covers FR-01.86
  it("keeps it as Not sent, to be restored or removed, and a resend of it is refused", async () => {
    const t = setup();
    const { id } = await t.queue("never ran", { clientId: "c-1" });
    t.s.end("process_ended");
    expect(t.users()[0]).toMatchObject({ text: "never ran", takenBack: "kept", queued: false, takingBack: false });
    expect(t.s.hasUnconfirmedSend()).toBe(false);
    expect(t.s.msgs.takeBack.tookBack("c-1")).toBe(true);
    await t.act({ type: "take_back", id, action: "edit" });
    expect(t.replies).toEqual([{ type: "take_back", id, result: "taken", handback: { text: "never ran", images: [], missingImages: 0 } }]);
  });

  // @covers FR-01.86
  it("leaves a started message and a phone message as they are", async () => {
    const t = setup();
    const { uuid } = await t.queue("it ran");
    t.feed(life(uuid, "started"), life("phone", "queued"), replayOf("phone", "from the phone"));
    t.s.end("process_ended");
    expect(t.users().map((u) => u.takenBack)).toEqual([undefined, undefined]);
  });

  // @covers FR-01.86
  it("changes nothing on a CLI that never named one of our uuids", async () => {
    const t = setup();
    t.feed(initLine());
    await t.act({ type: "send", text: "unknown fate" });
    t.s.end("process_ended");
    expect(t.users()[0]).toMatchObject({ text: "unknown fate", queued: false });
    expect(t.users()[0]!.takenBack).toBeUndefined();
  });

  // @covers FR-01.86
  it("an open Remove is fulfilled", async () => {
    const t = setup();
    const { id } = await t.queue("drop me");
    await t.act({ type: "take_back", id, action: "remove" });
    t.s.end("process_ended");
    expect(t.users()[0]).toMatchObject({ takenBack: "hidden", text: "" });
    expect(t.replies).toEqual([{ type: "take_back", id, result: "taken" }]);
  });

  // @covers FR-01.86
  it("an open Edit hands the text to the asking page, which holds the reservation", async () => {
    const t = setup();
    const { id } = await t.queue("edit me");
    await t.act({ type: "take_back", id, action: "edit" });
    t.s.end("process_ended");
    expect(t.users()[0]!.takenBack).toBe("kept");
    expect(t.replies).toEqual([{ type: "take_back", id, result: "taken", handback: { text: "edit me", images: [], missingImages: 0 } }]);
    const other: Reply[] = [];
    await handleClientFrame({ ...t.ctx, reply: (f) => void other.push(f) }, { type: "take_back", id, action: "edit" });
    expect(other.map((r) => r.result)).toEqual(["busy"]);
  });

  // @covers FR-01.86
  it("an open Edit of a page that is gone keeps the message for any page", async () => {
    const asker = () => undefined;
    const t = setup({ reply: asker });
    const { id } = await t.queue("asker left");
    await t.act({ type: "take_back", id, action: "edit" });
    t.s.msgs.takeBack.release(asker);
    t.s.end("process_ended");
    const other: Reply[] = [];
    await handleClientFrame({ ...t.ctx, reply: (f) => void other.push(f) }, { type: "take_back", id, action: "edit" });
    expect(other).toMatchObject([{ result: "taken", handback: { text: "asker left" } }]);
  });
});

describe("proof that arrives after the end", () => {
  const proofs = { "a started line": (uuid: string) => life(uuid, "started"), "its own replay": (uuid: string) => replayOf(uuid, "it ran after all") };
  for (const [what, proof] of Object.entries(proofs)) {
    describe(what, () => {
      // @covers FR-01.86
      it("makes a waiting, a removed and an edited message an ordinary sent one again", async () => {
        for (const action of [null, "remove", "edit"] as const) {
          const t = setup();
          const store: KeptMessages = new Map();
          t.s.msgs.takeBack.adopt(store);
          const { id, uuid } = await t.queue("it ran after all", { clientId: "c-1", images: ["/pastes/a.png"] });
          if (action) await t.act({ type: "take_back", id, action });
          t.s.end("process_ended");
          const patches: unknown[] = [];
          t.s.subscribe((f) => void (f.type === "item_updated" && patches.push(f.patch)));
          const before = t.replies.length;
          t.feed(proof(uuid));
          expect(t.users()[0]).toMatchObject({ text: "it ran after all", images: ["a.png"], queued: false, takingBack: false });
          expect(t.users()[0]).not.toHaveProperty("takenBack");
          expect(patches).toEqual([expect.objectContaining({ takenBack: "none" })]);
          expect(store.size).toBe(0);
          expect(t.s.msgs.takeBack.holds(id)).toBe(false);
          expect(t.s.msgs.takeBack.tookBack("c-1")).toBe(false);
          expect(t.replies.slice(before)).toEqual(action === "edit" ? [{ type: "take_back", id, result: "already_started" }] : []); // only a page that got the text is told
          await t.act({ type: "take_back", id, action: "edit" });
          expect(t.replies.at(-1)).not.toHaveProperty("handback");
        }
      });
    });
  }

  // @covers FR-01.86
  it("does not undo a cancel that Claude Code announced", async () => {
    const t = setup();
    const { id, uuid } = await t.queue("cancelled for good");
    await t.act({ type: "take_back", id, action: "remove" });
    t.feed(life(uuid, "cancelled"));
    t.s.end("process_ended");
    t.feed(life(uuid, "started"));
    expect(t.users()[0]!.takenBack).toBe("hidden");
  });
});
