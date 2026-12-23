/*
 * chat-take-back.evidence.test.ts — what an announced cancel, an own `started` and the end of a turn may change
 * (FR-01.86, T-4..T-8).
 */
import { describe, expect, it } from "vitest";

import { ConfirmLedger } from "./chat-confirm.js";
import { initLine, resultLine } from "./chat-fake-child.js";
import { life, replayOf, setup } from "./chat-take-back.harness.js";

type Setup = ReturnType<typeof setup>;

describe("an announced cancel counts however the request ends", () => {
  const ends: [string, (t: Setup) => void][] = [
    ["the process ends", (t) => t.s.end("process_ended")],
    ["an error answers", (t) => t.answer({ error: "boom" }, "error")],
    ["cancelled: false answers", (t) => t.answer({ cancelled: false })],
  ];
  for (const [how, end] of ends) {
    describe(how, () => {
      // @covers FR-01.86
      it("Edit keeps it and hands it back; Remove hides it", async () => {
        for (const action of ["edit", "remove"] as const) {
          const t = setup();
          const { id, uuid } = await t.queue("announced");
          await t.act({ type: "take_back", id, action });
          t.feed(life(uuid, "cancelled"));
          end(t);
          expect(t.users()[0]).toMatchObject({ takenBack: action === "edit" ? "kept" : "hidden", takingBack: false, queued: false });
          expect(t.replies).toEqual([{ type: "take_back", id, result: "taken", ...(action === "edit" ? { handback: { text: "announced", images: [], missingImages: 0 } } : {}) }]);
        }
      });
    });
  }
});

describe("once our uuids are named, only the named message is confirmed", () => {
  // @covers FR-01.86
  it("the newer one starting first leaves the older one waiting, with a take back that reaches the CLI", async () => {
    const t = setup();
    const older = await t.queue("older");
    const newer = await t.queue("newer");
    t.feed(life(newer.uuid, "started"), replayOf(newer.uuid, "newer"), resultLine(), initLine());
    expect(t.users().map((u) => u.queued)).toEqual([true, false]);
    await t.act({ type: "take_back", id: older.id, action: "remove" });
    expect(t.lastRequest()).toMatchObject({ request: { subtype: "cancel_async_message", message_uuid: older.uuid } });
  });

  // @covers FR-01.86
  it("a started line for a uuid the ledger does not hold leaves the turn free to confirm", () => {
    const gone: string[] = [];
    const ledger = new ConfirmLedger((id) => gone.push(id));
    ledger.sentMessage("idle", "hello", false, "u-idle");
    ledger.started("unknown", false);
    ledger.turnEnded();
    expect(gone).toEqual(["idle"]);
  });
});

describe("a turn started from the phone", () => {
  // @covers FR-01.86
  it("that picks up a waiting message leaves a later idle command to be confirmed by its own turn", async () => {
    const t = setup();
    t.feed(initLine(), life("phone", "queued"), replayOf("phone", "from the phone"));
    const { uuid } = await t.queue("picked up");
    t.feed(life(uuid, "started"), resultLine());
    await t.act({ type: "send", text: "/context" });
    t.feed(initLine(), resultLine());
    expect(t.s.hasUnconfirmedSend()).toBe(false);
  });
});

describe("what is held, and for how long", () => {
  // @covers FR-01.86
  it("a message that no longer waits is dropped when its turn ends, also on a CLI that never names a uuid", async () => {
    const t = setup();
    t.feed(initLine());
    await t.act({ type: "send", text: "waits" });
    await t.act({ type: "send", text: "also waits" });
    const ids = t.users().map((u) => u.id);
    const held = () => ids.map((id) => t.s.msgs.takeBack.holds(id));
    t.feed({ type: "user", message: { role: "user", content: "waits" }, isReplay: true });
    expect(held()).toEqual([true, true]);
    t.feed(resultLine());
    expect(held()).toEqual([false, true]);
  });

  // @covers FR-01.86
  it("a kept message stays held over later turns", async () => {
    const t = setup();
    const { id, uuid } = await t.queue("kept");
    t.feed(life(uuid, "cancelled"), resultLine(), initLine(), resultLine());
    expect(t.s.msgs.takeBack.holds(id)).toBe(true);
  });

  // @covers FR-01.86
  it("the cap on own uuids never drops one that can still be handed back", async () => {
    const t = setup();
    const { uuid } = await t.queue("oldest, still waiting");
    for (let i = 0; i < 2100; i++) {
      t.s.msgs.takeBack.sent(`x${i}`, `uu-${i}`, { text: "x", images: [] });
      t.s.msgs.takeBack.turnEnded();
    }
    expect(t.s.msgs.takeBack.owns(uuid)).toBe(true);
    expect(t.s.msgs.takeBack.owns("uu-0")).toBe(false);
  });
});

describe("a repeated send whose attachment is gone", () => {
  // @covers FR-01.86
  it("still says the message was taken back", async () => {
    let present = true;
    const t = setup({ imageOk: () => present });
    const { id } = await t.queue("with a file", { clientId: "c-9", images: ["/pastes/a.png"] });
    await t.act({ type: "take_back", id, action: "remove" });
    t.answer({ cancelled: true });
    present = false;
    await expect(t.act({ type: "send", text: "with a file", images: ["/pastes/a.png"], clientId: "c-9" })).rejects.toMatchObject({ code: "message_taken_back" });
  });
});
