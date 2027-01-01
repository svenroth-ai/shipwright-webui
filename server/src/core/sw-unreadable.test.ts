/*
 * What the owner of a 2.0 change reads (FR-01.01, FR-01.86): a change that cannot be read keeps its name, and a
 * digest never stands in a row. Invented values only.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { swTaskCards } from "./sw-board.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { swChatFrame } from "./sw-chat.js";
import { buildSwMissionContext } from "./sw-mission.js";
import type { SwStatus } from "./sw-status-reader.js";

const root = mkdtempSync(path.join(tmpdir(), "sw-unreadable-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const DIGEST = "a1b2".repeat(16);
const project = { id: "p1", path: "/unreadable", settings: { shipwrightVersion: "2.0" as const } };
const listed = (over: object) =>
  ({ id: "blue-button", intent: null, next_step: "plan", reason: null, stop: null, open_decisions: null, delivery: null, unavailable: null, ...over });
const card = (over: object, dir = project.path) =>
  swTaskCards({ ...project, path: dir }, { status: { schema_version: 1, changes: [listed(over)] } as unknown as SwStatus, error: null })[0]!;
const gone = { next_step: null, unavailable: "GitHub cannot be read" };

describe("a change that cannot be read", () => {
  // @covers FR-01.01
  it("keeps the title last read, and the reason is not part of it", () => {
    card({ title: "A blue button" });
    expect(card(gone)).toMatchObject({ title: "A blue button", swUnavailable: "GitHub cannot be read", taskStateId: "blocked", readOnlyNote: "GitHub cannot be read" });
  });

  // @covers FR-01.01
  it("is named by its id where no title was read, also one of another project", () => {
    expect(card(gone, "/other-folder").title).toBe("blue-button");
  });

  // @covers FR-01.01
  it("has no such field once it can be read", () => {
    expect(card({ title: "A blue button" })).not.toHaveProperty("swUnavailable");
  });
});

describe("a digest in what a run reported", () => {
  const runs = path.join(root, "runs");
  mkdirSync(path.join(runs, "2026-01-01T00-00-00-000Z"), { recursive: true });
  writeFileSync(
    path.join(runs, "2026-01-01T00-00-00-000Z", "output.log"),
    [JSON.stringify({ step: "review-plan", reason: DIGEST }), JSON.stringify({ step: "implement", reason: "Commit the implementation" }), JSON.stringify({ step: "Delivered", reason: "Merged" })].join("\n"),
  );

  // @covers FR-01.86
  it("is the tooltip of its chat row, not its text", () => {
    const change = { schema_version: 1, id: "one", run_active: false } as unknown as SwChangeDetail;
    const { items } = swChatFrame("p1", { change, error: null }, runs);
    expect(items[0]).toMatchObject({ text: "Review-plan", title: DIGEST });
    expect(items[1]).toMatchObject({ text: "Implement: Commit the implementation" });
    expect(items[1]).not.toHaveProperty("title");
  });

  // @covers FR-01.66
  it("is not the explanation of a Mission card", () => {
    const change = { schema_version: 1, id: "one", next_step: "implement", steps: [{ step: "review-plan", verdict: "approved", reason: DIGEST, model: "model-x" }] } as unknown as SwChangeDetail;
    const cards = buildSwMissionContext("one", { change, error: null }, { available: false }).record.feed.cards;
    expect(cards[0]).toMatchObject({ text: "Review plan: approved", explanation: "model-x" });
    expect(JSON.stringify(cards)).not.toContain(DIGEST);
  });
});
