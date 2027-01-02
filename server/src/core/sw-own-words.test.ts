/*
 * No page of a 2.0 change shows a sentence of `sw` that tells the operator to run a
 * terminal command; where the step tells what happened, the WebUI says it itself.
 * The core's sentences are copied from tools/sw_reviewer.py and tools/sw_delivery.py.
 * Invented changes and logs only.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createSwTaskRouter } from "../external/sw-task/routes.js";
import { swTaskCards } from "./sw-board.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { swChatFrame } from "./sw-chat.js";
import { continueSwChange } from "./sw-continue.js";
import { swInboxEntries } from "./sw-inbox.js";
import { swRememberFailure } from "./sw-late-failures.js";
import { swRunFolder, swRunOutcome } from "./sw-last-run.js";
import { stepCards } from "./sw-mission-steps.js";

const ID = "invented-change";
const RUN = "2027-01-02T10-22-40-724Z";
const REVIEWER = `Reviewer unavailable: the invented reviewer is off. After resolution, continue with sw loop ${ID}.`;
const SYNC = `Main has moved to abc1234. Fetch and merge origin/main, commit, then run sw sync ${ID}.`;
const DELIVERED =
  `abc1234\nKept the worktree /p/w: this command runs inside it. From /p run: python -m sw deliver ${ID}. Branch change/${ID} stays.`;
const SAID = 'The step "Review cross" could not run.';
const SYNC_SAID = 'The step "Sync" brings the branch up to date with main.';
const COMMAND = /sw (loop|sync|deliver|resume)|python -m sw/;
const report = (step: string, reason: string) => JSON.stringify({ step, reason });
/** What a loop prints when a review it announced cannot run. */
const UNAVAILABLE = [report("plan", "Write it"), report("review-cross", "Resolve the implementation findings"), report("review-cross", REVIEWER)];

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sw-own-words-"));
  writeFileSync(path.join(dir, "sw.py"), "");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const runs = () => swRunFolder(dir, "p1", ID);
function ran(lines: string[], code: number | null): string {
  const folder = path.join(runs(), RUN);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "output.log"), `${lines.join("\n")}\n`);
  if (code !== null) writeFileSync(path.join(folder, "exit.json"), JSON.stringify({ code, endedAt: "2027-01-02T10:25:56Z" }));
  return folder;
}
const change = (over: Record<string, unknown> = {}) =>
  ({ schema_version: 1, id: ID, intent: "Invented", next_step: "review-cross", run_active: false, ...over }) as unknown as SwChangeDetail;
const chat = (c: SwChangeDetail) => swChatFrame("p1", { change: c, error: null }, runs());
const project = () => ({ id: "p1", name: "p1", path: dir, settings: { shipwrightVersion: "2.0" as const } });
const cards = (c: object) =>
  swTaskCards(project(), { status: { schema_version: 1, changes: [c] as never }, error: null }, { load: () => ({}) }, dir);
const missionNotes = async (c: SwChangeDetail) => {
  const router = createSwTaskRouter({
    operatorGuard: (_c, next) => next(),
    getProjectById: project,
    status: { read: () => ({ status: { schema_version: 1, changes: [c] as never }, error: null }) },
    changes: { read: () => ({ change: c, error: null }) } as never,
    documents: { text: async () => null, peek: () => null } as never,
    dataDir: dir,
    hasEntry: () => true,
  });
  const res = await router.request(`/api/external/tasks/sw:p1:${ID}/mission-context`);
  return ((await res.json()) as { context: { record: { feed: { cards: { kind: string; text: string }[] } } } }).context.record.feed.cards;
};

describe("the chat of a change", () => {
  // @covers FR-01.86
  it.each([["handed back", 3], ["failed", 1]])("says a review that could not run itself when the run %s", (_how, code) => {
    ran(UNAVAILABLE, code);
    const frame = chat(change());
    expect(frame.items.map((i) => (i as { text: string }).text)).toContain(SAID);
    expect(JSON.stringify(frame)).not.toMatch(COMMAND);
  });

  // @covers FR-01.86
  it("keeps the announcement of a review while the run that printed why it cannot run still works", () => {
    ran(UNAVAILABLE, null);
    const frame = chat(change({ run_active: true }));
    expect(frame.working).toBe("Review-cross: Resolve the implementation findings");
    expect(JSON.stringify(frame)).not.toMatch(COMMAND);
  });

  // @covers FR-01.86
  it("says the sync step and a delivery in its own words", () => {
    ran([report("sync", SYNC), report("Delivered", DELIVERED)], 0);
    const frame = chat(change({ next_step: "Delivered", delivery: { status: "delivered", revision: "abc1234" } }));
    expect(frame.items.map((i) => (i as { text: string }).text)).toEqual([SYNC_SAID, "Delivered: abc1234"]);
    ran([report("sync", SYNC)], null);
    expect(chat(change({ next_step: "sync", run_active: true })).working).toBe(SYNC_SAID);
  });
});

describe("the board card of a change", () => {
  // @covers FR-01.01
  it("says the sync step in its own words", () => {
    expect(cards(change({ next_step: "sync", reason: SYNC }))[0]!.readOnlyNote).toBe(SYNC_SAID);
  });
});

describe("the feed of a change", () => {
  // @covers FR-01.04
  it("says a review that could not run, as why the last run stopped", async () => {
    ran(UNAVAILABLE, 1);
    const notes = await missionNotes(change());
    expect(notes.map((c) => c.text)).toContain(`The last run stopped: ${SAID}`);
    expect(JSON.stringify(notes)).not.toMatch(COMMAND);
  });

  // @covers FR-01.04
  it("says a failed sync step in its own words", () => {
    const shown = stepCards([{ step: "sync", result: "failed", reason: `sync did not advance: ${SYNC}` }]);
    expect(shown[0]!.explanation).toBe(SYNC_SAID);
  });
});

describe("a recorded stop after a Resume that failed afterwards", () => {
  // @covers FR-01.04
  it("shows on its Inbox row, card and chat why, without a terminal command", async () => {
    const folder = ran(UNAVAILABLE, 1);
    const stopped = change({ next_step: "stop", stop: "Held", question: { question: "Held", answer_kind: "resume" } });
    const failed = await continueSwChange(dir, runs(), change({ run_active: false }), {
      spawn: async (command) => ({ code: 0, stdout: command === "git" ? `worktree ${dir}/w\nbranch refs/heads/change/${ID}\n` : "{}", stderr: "" }),
      startRun: async () => ({ error: swRunOutcome(folder)!.error }),
    }).then(() => "", (err: Error) => err.message);
    expect(failed).toBe(`The change was not continued: its run stopped at once: ${SAID}`);
    swRememberFailure(runs(), failed, Date.now() + 60_000);

    const rows = swInboxEntries(
      { getKnownProjectIds: () => ["p1"], getProjectById: project, dataDir: dir },
      { read: () => ({ status: { schema_version: 1, changes: [stopped] as never }, error: null }) },
    );
    expect(rows[0]!.text).toContain(SAID);
    const card = cards(stopped)[0]!.readOnlyNote;
    expect(card).toContain(SAID);
    expect(JSON.stringify([rows, card, chat(stopped), await missionNotes(stopped)])).not.toMatch(COMMAND);
  });
});
