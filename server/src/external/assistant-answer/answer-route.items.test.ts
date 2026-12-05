/*
 * answer-route.items.test.ts — the answer of a PROPOSING watcher is sent only for an item the operator approved, once
 * (wake-session WU 5, FR-01.79; brief 6). A recording pty manager, a real transcript and the real audit and item files
 * in temp folders (never the real ~/.claude or ~/.shipwright-webui). Every refusal must leave the pty untouched.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { fileAnswerItems } from "./answer-items.js";
import {
  MENU_SCREEN, TASK_ID, WATCHER, answerHarness, askEntry, stateWith, toolResult, userEntry, type AnswerHarness, type HarnessOptions,
} from "./answer-route.test-fixtures.js";

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const ANSWER = "Yes, publish it.";
const AT = "2026-12-02T09:30:00Z";
const item = (over: Record<string, unknown> = {}) => ({
  rev: 3, kind: "watcher_answer", assistant: WATCHER, ref: "a-1", sessionTaskId: TASK_ID, at: AT, state: "approved", reason: "x; proposed answer: Yes",
  decidedBy: "you", answerLength: ANSWER.length, answerSha256: sha(ANSWER), ...over,
});
const proposes = (items: Record<string, unknown>, stage = "proposes") => stateWith({ stage, items });
const body = (over: Record<string, unknown> = {}) => ({ assistant: WATCHER, turnRef: "a-1", answer: ANSWER, itemId: "item-1", ...over });

let h: AnswerHarness;
const dirs: string[] = [];
const make = (o: HarnessOptions = {}) => (h = answerHarness(o));
afterEach(() => {
  h?.cleanup();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const refusedWith = async (res: Response, reason: string) => {
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: "answer_refused", reason });
  expect(h.writes).toEqual([]);
};

describe("a proposing watcher's approved answer is sent once", () => {
  // @covers FR-01.79
  it.each([
    ["approved by the operator in the Inbox", { state: "approved" }],
    ["marked executing by Leadwright before it posts", { state: "executing" }],
    ["approved by the operator in words in the session", { state: "approved", decidedBy: "operator-turn:t-9" }],
  ])("an item %s is sent, and the item id is stored as written", async (_label, over) => {
    make({ state: proposes({ "item-1": item(over) }) });
    const res = await h.post(body());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sent: true, result: "sent", kind: "text" });
    expect(h.writes).toHaveLength(1);
    expect(h.items.get("item-1")).toMatchObject({ state: "written", taskId: TASK_ID, assistant: WATCHER, turnRef: "a-1" });
  });

  // @covers FR-01.79
  it("the item id is stored as writing BEFORE the text reaches the terminal, and as written after", async () => {
    make({ state: proposes({ "item-1": item() }) });
    const seen: Array<string | undefined> = [];
    h.ptyManager.write.mockImplementationOnce((_id: string, data: string, from?: "operator" | "server", onDone?: (err?: Error) => void) => {
      seen.push(h.items.get("item-1")?.state);
      h.writes.push({ data, from });
      onDone?.();
    });
    expect((await h.post(body())).status).toBe(200);
    expect(seen).toEqual(["writing"]);
    expect(h.items.get("item-1")?.state).toBe("written");
  });

  // @covers FR-01.79
  it("a proposing watcher with no item id is refused item_required", async () => {
    make({ state: proposes({ "item-1": item() }) });
    await refusedWith(await h.post(body({ itemId: undefined })), "item_required");
  });

  // @covers FR-01.79
  it.each([
    ["an item that does not exist", { itemId: "item-404" }, {}, "item_not_approved"],
    ["an item still open", {}, { state: "open", decidedBy: undefined }, "item_not_approved"],
    ["a declined item", {}, { state: "declined" }, "item_not_approved"],
    ["a gone item", {}, { state: "gone", decidedBy: undefined }, "item_not_approved"],
    ["an item an assistant approved, not the operator", {}, { decidedBy: "writer" }, "item_not_approved"],
    ["an approved item with no decider", {}, { decidedBy: undefined }, "item_not_approved"],
    ["a notice item", {}, { notice: true }, "item_not_approved"],
    ["an item of another kind", {}, { kind: "message" }, "item_not_approved"],
    ["another assistant's item", {}, { assistant: "someone-else" }, "item_not_approved"],
    ["an item for another task", {}, { sessionTaskId: "another-task" }, "item_mismatch"],
    ["an item for another turn", {}, { ref: "a-2" }, "item_mismatch"],
    ["a text whose sha256 differs from the item's", { answer: `${ANSWER} Also ship it.` }, {}, "item_text_mismatch"],
    ["an item with no recorded sha256", {}, { answerSha256: undefined }, "item_text_mismatch"],
    ["an item whose recorded length differs", {}, { answerLength: 3 }, "item_text_mismatch"],
  ])("refuses %s and writes nothing", async (_label, request, over, reason) => {
    make({ state: proposes({ "item-1": item(over) }) });
    await refusedWith(await h.post(body(request)), reason);
    expect(h.items.get("item-1")).toBeNull();
  });

  // @covers FR-01.79
  it("a stage that is neither proposes nor acts is refused, and an itemId is checked in stage acts too", async () => {
    make({ state: proposes({ "item-1": item() }, "watches") });
    await refusedWith(await h.post(body()), "assistant_not_acting");
    h.cleanup();
    make({ state: proposes({ "item-1": item({ answerSha256: sha("another text") }) }, "acts") });
    await refusedWith(await h.post(body()), "item_text_mismatch");
    h.cleanup();
    make({ state: proposes({}, "acts") });
    expect((await h.post(body({ itemId: undefined }))).status).toBe(200); // an acting watcher still sends with no item
  });

  // @covers FR-01.79
  it("items the state reader found invalid make the answer 503 and nothing is written", async () => {
    make({ state: stateWith({ stage: "proposes", itemsInvalid: "invalid at /items/item-1" }) });
    const res = await h.post(body());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "leadwright_state_unusable", reason: "items_invalid" });
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.79
  it("an item id that is not a record key is a 400", async () => {
    make({ state: proposes({ "item-1": item() }) });
    for (const itemId of ["-x", "a/b", "", 7]) {
      const res = await h.post(body({ itemId }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_request", field: "itemId" });
    }
    expect(h.writes).toEqual([]);
  });
});

describe("an item is written at most once", () => {
  // @covers FR-01.79
  it("a replay of a written item answers already_sent with the original result and writes nothing", async () => {
    make({ state: proposes({ "item-1": item() }) });
    const first = (await (await h.post(body())).json()) as Record<string, unknown>;
    const again = await h.post(body());
    expect(again.status).toBe(200);
    const replay = (await again.json()) as Record<string, unknown>;
    expect(replay).toEqual({ ...first, result: "already_sent" });
    expect(h.writes).toHaveLength(1);
  });

  // @covers FR-01.79
  it("the replay is answered from the stored record: after a WebUI restart, with the task done, and with no terminal", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wu5-items-"));
    dirs.push(dir);
    make({ state: proposes({ "item-1": item() }), items: fileAnswerItems(dir) });
    const first = (await (await h.post(body())).json()) as Record<string, unknown>;
    h.cleanup();
    // A new server over the same data folder; the item has moved to executing -> the task is gone from the terminal.
    make({ state: proposes({ "item-1": item({ state: "executing" }) }), items: fileAnswerItems(dir), task: { state: "done" }, ptyProgram: null });
    const res = await h.post(body());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...first, result: "already_sent" });
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.79
  it("a used id asked for another task, assistant or turn is item_mismatch, not already_sent", async () => {
    make({ state: proposes({ "item-1": item() }) });
    expect((await h.post(body())).status).toBe(200);
    await h.post(body()).then((r) => expect(r.status).toBe(200));
    const writes = h.writes.length;
    const res = await h.post(body({ turnRef: "a-2" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "answer_refused", reason: "item_mismatch" });
    expect(h.writes).toHaveLength(writes);
  });

  // @covers FR-01.79
  it("a used id posted with another text is item_text_mismatch, never the first result", async () => {
    make({ state: proposes({ "item-1": item() }) });
    expect((await h.post(body())).status).toBe(200);
    const writes = h.writes.length;
    const res = await h.post(body({ answer: "Something else entirely." }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "answer_refused", reason: "item_text_mismatch" });
    expect(h.writes).toHaveLength(writes);
  });

  // @covers FR-01.79
  it("a crash after the id was stored and before the terminal write: the repeat is send_indeterminate and writes nothing", async () => {
    make({ state: proposes({ "item-1": item() }) });
    h.items.markWriting("item-1", { taskId: TASK_ID, assistant: WATCHER, turnRef: "a-1" }, AT);
    const res = await h.post(body());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "send_indeterminate", itemId: "item-1" });
    expect(h.writes).toEqual([]);
    expect(h.items.get("item-1")?.state).toBe("writing"); // nothing clears it by itself
  });

  // @covers FR-01.79
  it("a pty write that throws spends the item: the repeat is send_indeterminate, not a second write", async () => {
    make({ state: proposes({ "item-1": item() }) });
    h.ptyManager.write.mockImplementationOnce(() => {
      throw new Error("pty gone");
    });
    expect((await h.post(body())).status).toBe(503);
    const again = await h.post(body());
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: "send_indeterminate" });
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.79
  it("an audit line that cannot be written writes nothing and gives the item back: a retry can send it", async () => {
    let fail = true;
    const audit = { read: () => [] as never[], append: () => { if (fail) throw new Error("disk full"); } };
    make({ state: proposes({ "item-1": item() }), audit });
    const res = await h.post(body());
    expect(res.status).toBe(503);
    expect(h.writes).toEqual([]);
    expect(h.items.get("item-1")).toBeNull();
    fail = false;
    expect((await h.post(body())).status).toBe(200);
    expect(h.writes).toHaveLength(1);
  });

  // @covers FR-01.79
  it("an item store that cannot be written writes nothing and answers 503", async () => {
    const items = { ...fileAnswerItems(mkdtempSync(path.join(tmpdir(), "wu5-items-"))), markWriting: () => { throw new Error("read-only"); } };
    make({ state: proposes({ "item-1": item() }), items });
    const res = await h.post(body());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "answer_audit_unavailable" });
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.79
  it("a menu answer for an item stores landed with the item, and the replay reports it", async () => {
    make({
      state: proposes({ "item-1": item({ ref: "toolu_1", answerSha256: sha("Green"), answerLength: 5 }) }),
      transcript: [userEntry("u-1"), askEntry("a-2", "toolu_1")],
      screen: MENU_SCREEN,
      onLandPoll: () => [toolResult("u-2", "toolu_1")],
    });
    const first = await h.post({ assistant: WATCHER, turnRef: "toolu_1", answer: "Green", itemId: "item-1" });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ kind: "menu", option: 2, landed: true, result: "sent" });
    const again = (await (await h.post({ assistant: WATCHER, turnRef: "toolu_1", answer: "Green", itemId: "item-1" })).json()) as Record<string, unknown>;
    expect(again).toMatchObject({ result: "already_sent", kind: "menu", option: 2, landed: true });
    expect(h.writes).toHaveLength(1);
  });
});
