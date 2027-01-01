import { describe, expect, it, vi } from "vitest";
import { readSwSnapshot, SW_MISSING_REASON, swCampaigns, swCardsFor, swTaskCards } from "./sw-board.js";
import { STATUS } from "./sw-status.fixtures.js";

const project = { id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
const cards = () => swTaskCards(project, { status: STATUS, error: null });
const card = (name: string) => cards().find((c) => c.taskId === `sw:p1:${name}`)!;

describe("2.0 changes as task cards", () => {
  // @covers FR-01.01
  it("shows the next step with the card's existing status", () => {
    const shown = (name: string) => [card(name).state, card(name).taskStateId ?? null];
    expect(shown("shipped")).toEqual(["done", null]);
    expect(shown("building-the-test-view")).toEqual(["active", null]);
    expect(shown("needs-an-answer")).toEqual(["idle", "waiting"]);
    expect(shown("needs-consent")).toEqual(["idle", "waiting"]);
    expect(shown("blocked-by-a-check")).toEqual(["idle", "blocked"]);
    expect(shown("has-findings")).toEqual(["idle", "blocked"]);
  });

  // @covers FR-01.01
  it("takes the card's runtime from the export's client", () => {
    const runtime = (client: string | null | undefined) =>
      swTaskCards(project, { status: { ...STATUS, changes: [{ ...STATUS.changes[0]!, client }] }, error: null }).find((c) => c.taskId === `sw:p1:${STATUS.changes[0]!.id}`)!.runtime;
    expect([runtime("codex"), runtime("claude"), runtime(null), runtime(undefined)]).toEqual(["codex", "claude", "claude", "claude"]);
  });

  // @covers FR-01.01
  it("is read-only, namespaced and carries the delivered revision", () => {
    expect(cards().every((c) => c.readOnly && c.taskId.startsWith("sw:p1:"))).toBe(true);
    expect(card("shipped")).toMatchObject({ sessionUuid: "abc1234def", createdAt: "2026-12-20T10:00:00+01:00" });
    expect(card("blocked-by-a-check").readOnlyNote).toBe("Review rejected three times");
  });

  // @covers FR-01.01
  it("says why an unavailable change, an unreadable plan or a failed read", () => {
    expect(card("broken-record")).toMatchObject({ title: "broken-record", swUnavailable: "The branch holds no change record", taskStateId: "blocked" });
    expect(card(":campaign:bad-plan").title).toBe("Campaign bad-plan.json: Invalid schema version");
    const failed = swTaskCards(project, { status: null, error: "boom" });
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ title: "Shipwright 2.0 status could not be read: boom", taskStateId: "blocked" });
    const stale = swTaskCards(project, { status: STATUS, error: "boom" });
    expect(stale).toHaveLength(cards().length + 1);
  });

  // @covers FR-01.01
  it("says that the first read is running instead of staying empty", () => {
    const loading = swTaskCards(project, { status: null, error: null });
    expect(loading.map((c) => c.title)).toEqual(["Reading the Shipwright 2.0 status…"]);
  });

  // @covers FR-01.01
  it("runs nothing without sw.py and nothing for a 1.0 project", () => {
    const reader = { read: vi.fn(() => ({ status: STATUS, error: null })) };
    const missing = readSwSnapshot(project, reader, () => false);
    expect(swTaskCards(project, missing).map((c) => c.title)).toEqual([SW_MISSING_REASON]);
    expect(swCardsFor([{ id: "old", path: "/o" }, { id: "one", path: "/o", settings: { shipwrightVersion: "1.0" } }], reader)).toEqual([]);
    expect(reader.read).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("keeps one broken project from failing the others", () => {
    const broken = { id: "p2", path: "", settings: project.settings };
    const reader = { read: () => { throw new Error("nope"); } };
    const out = swCardsFor([broken, broken], reader);
    expect(out).toHaveLength(2);
    expect(out[0].title).toContain("Shipwright 2.0");
  });
});

describe("2.0 campaigns", () => {
  // @covers FR-01.33
  it("maps members onto the existing step states and leaves unreadable plans to the cards", () => {
    const [campaign, ...rest] = swCampaigns({ status: STATUS, error: null }, "p1");
    expect(rest).toEqual([]);
    expect(campaign).toMatchObject({ slug: "first-campaign", readOnly: true, status: "active", done: 1, total: 6 });
    expect(campaign.steps.map((s) => s.status)).toEqual(["complete", "pending", "pending", "in_progress", "pending", "escalated"]);
    expect(campaign.nextPending?.id).toBe("b");
    expect(campaign.steps.map((s) => s.swState ?? null)).toEqual([null, "ready", "waiting", null, null, null]);
    expect(campaign.steps.map((s) => s.note ?? null)).toEqual([null, null, null, null, "Without a worktree", "Stopped"]);
    expect(swCampaigns({ status: null, error: "boom" }, "p1")).toEqual([]);
  });
});

describe("what a 2.0 campaign member says", () => {
  const member = (id: string, over: object) => ({ id, intent: id, depends_on: [] as string[], state: "under way" as const, stop: null, unavailable: null, ...over });
  const steps = (...members: Array<ReturnType<typeof member>>) =>
    swCampaigns({ status: { schema_version: 1, changes: [{ ...STATUS.changes[0], id: "here" }], campaigns: [{ id: "c", reason: null, changes: members }] }, error: null }, "p1")[0];

  // @covers FR-01.33
  it("names the predecessors a waiting member still needs, as the export lists them", () => {
    const view = steps(
      member("a", { state: "delivered" }),
      member("b", {}),
      member("w", { state: "waits", depends_on: ["a", "b"], missing_predecessors: ["b"] }),
      member("x", { state: "waits", depends_on: ["a", "b"] }),
    );
    expect(view.steps.map((s) => s.waitsFor ?? null)).toEqual([null, null, ["b"], ["b"]]);
    expect(view.nextPending).toBeNull();
  });

  // @covers FR-01.33
  it("gives sw's words, unavailable first, and a task page only to an existing change", () => {
    const view = steps(
      member("here", { unavailable: "The branch holds no change record", stop: "Review rejected", reason: "Review rejected" }),
      member("branch", { reason: "Without a worktree" }),
      member("later", { state: "can start now" }),
    );
    expect(view.steps.map((s) => [s.status, s.note ?? null, s.taskId ?? null])).toEqual([
      ["failed", "The branch holds no change record\nReview rejected", "sw:p1:here"],
      ["pending", "Without a worktree", null],
      ["pending", null, null],
    ]);
  });
});

describe("what the export says about a change", () => {
  const one = (extra: object) =>
    swTaskCards(project, {
      status: { schema_version: 1, changes: [{ id: "one", intent: "i", next_step: "build", reason: null, stop: null, open_decisions: [], delivery: null, unavailable: null, ...extra }] },
      error: null,
    })[0];

  // @covers FR-01.01
  it("uses the short name and the last activity, and falls back to the id", () => {
    expect(one({ title: "A short name", last_activity: "2026-12-30T08:00:00+01:00" })).toMatchObject({
      title: "A short name",
      lastJsonlSeenMtimeMs: Date.parse("2026-12-30T07:00:00Z"),
    });
    expect(one({ title: " ", last_activity: "soon" })).toMatchObject({ title: "one" });
    expect(one({ last_activity: null }).lastJsonlSeenMtimeMs).toBeUndefined();
  });

  // @covers FR-01.01
  it("marks a defect repair from the export's fix field only", () => {
    expect(one({ fix: true })).toMatchObject({ swFix: true });
    expect(one({ fix: false }).swFix).toBeUndefined();
    expect(one({ fix: "true" }).swFix).toBeUndefined();
    expect(one({}).swFix).toBeUndefined();
  });

  // @covers FR-01.01
  it("shows as running only what a loop works on, when the export knows", () => {
    expect(one({ run_active: true }).state).toBe("active");
    expect(one({ run_active: false }).state).toBe("idle");
    expect(one({ run_active: null }).state).toBe("active");
    expect(one({ next_step: "fix", run_active: true }).state).toBe("active");
    expect(one({ next_step: "fix", run_active: false }).taskStateId).toBe("blocked");
    expect(one({ next_step: "clarify", run_active: true }).taskStateId).toBeUndefined();
    expect(one({ next_step: "clarify", confirmation: { question: "Right?", answer: null } }).taskStateId).toBe("waiting");
    expect(one({ next_step: "clarify", question: { question: "Which?" } }).taskStateId).toBe("waiting");
  });

  // @covers FR-01.01
  it("reads a campaign step as its change's board card does", () => {
    const step = (run_active: boolean | null) =>
      swCampaigns({ status: { ...STATUS, changes: [{ ...STATUS.changes[0], delivery: null, next_step: "build", id: "d", run_active } as never] }, error: null }, "p1")[0].steps[3];
    expect([true, null, false].map((r) => [step(r).status, step(r).card?.state])).toEqual([
      ["in_progress", "active"],
      ["in_progress", "active"],
      ["pending", "idle"],
    ]);
  });
});

describe("age of the shown status", () => {
  // @covers FR-01.01
  it("is served with every card of the status it came from", () => {
    const readAt = "2026-12-30T08:00:00.000Z";
    const shown = swTaskCards(project, { status: STATUS, error: null, readAt });
    expect(shown.every((c) => c.statusReadAt === readAt)).toBe(true);
    expect(cards().some((c) => c.statusReadAt)).toBe(false);
  });
});
