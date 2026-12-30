/* A change at `review-approval`: card note, no "Resume", one feed note, one frame line. Invented ids. */
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { swApprovalWait } from "./sw-approval.js";
import { swTaskCards } from "./sw-board.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { swChatFrame } from "./sw-chat.js";
import { continueSwChange, SwNotContinued, swWhyNotResumable } from "./sw-continue.js";
import { swCurrentTask } from "./sw-current-task.js";
import { swProjectQuestions } from "./sw-inbox.js";
import { buildSwMissionContext } from "./sw-mission.js";

const HEAD = "5f3c2a1b".repeat(5);
const SAID = "Waiting for the written approval review of 5f3c2a1b.";
const change = (over: Record<string, unknown> = {}) =>
  ({ id: "a-change", intent: "Invented", next_step: "review-approval", reason: HEAD, stop: null, unavailable: null,
    run_active: false, delivery: { status: "not delivered", date: null, revision: null }, ...over }) as unknown as SwChangeDetail;
const project = { id: "p1", path: "/p" };
const status = (one: SwChangeDetail) => ({ schema_version: 1, changes: [one] }) as never;
const card = (one: SwChangeDetail) => swTaskCards(project, { status: status(one), error: null }, { load: () => ({}) })[0];

// @covers FR-01.01
describe("a change that waits for its approval review", () => {
  it("says so with the short head, and without a head where `sw` names none", () => {
    expect(swApprovalWait(change())).toBe(SAID);
    for (const reason of [null, "another text", "5f3c2a1b"]) {
      expect(swApprovalWait(change({ reason }))).toBe("Waiting for the written approval review.");
    }
    expect(swApprovalWait(change({ next_step: "wait" }))).toBeNull();
    expect(swApprovalWait(change({ delivery: { status: "delivered" } }))).toBeNull();
  });

  it("is the card's note in place of the head, with the card's usual state", () => {
    expect(card(change())).toMatchObject({ readOnlyNote: SAID, state: "idle" });
    expect(card(change()).taskStateId).toBeUndefined();
  });

  it("offers no Resume and starts nothing, also when it cannot be told whether a run works", async () => {
    for (const run_active of [false, null]) expect(swWhyNotResumable(change({ run_active }))).toBe(SAID);
    const page = swCurrentTask({ project: project as never, task: card(change()) }, { change: change(), error: null } as never);
    expect(page).toMatchObject({ swResume: false, swStop: false });
    const spawn = () => Promise.reject(new Error("must not run"));
    await expect(continueSwChange("/p", "/runs", change(), { spawn: spawn as never })).rejects.toEqual(new SwNotContinued(SAID));
  });

  it("keeps the normal rule for Stop run", () => {
    const page = swCurrentTask({ project: project as never, task: card(change()) }, { change: change({ run_active: true }), error: null } as never);
    expect(page.swStop).toBe(true);
  });

  it("is one note in the feed and one line in the chat frame, and no Inbox item", () => {
    const feed = buildSwMissionContext("a-change", { change: change(), error: null } as never, { available: false }).record.feed;
    expect(feed.cards.filter((c) => c.text === SAID)).toEqual([expect.objectContaining({ kind: "note" })]);
    const frame = swChatFrame("p1", { change: change(), error: null } as never, path.join(os.tmpdir(), "no-such-runs"));
    expect(frame.items.filter((item) => "text" in item && item.text === SAID)).toHaveLength(1);
    expect(swProjectQuestions("p1", { status: status(change()), error: null })).toEqual([]);
  });
});
