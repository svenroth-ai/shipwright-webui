/* "Start campaign" of a 2.0 project through the router: kept snapshot, refusals, one run, the client. Invented ids. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { swCampaigns } from "../../core/sw-board.js";
import { swCampaignLastRun, swCampaignRun, swCampaignStartRefusal, swDefaultClient } from "../../core/sw-campaign.js";
import type { SwCampaign } from "../../core/sw-status-types.js";
import { swLateNote } from "../../core/sw-late-failures.js";
import { SW_CAMPAIGN_CHANGED } from "./campaign-start.js";
import { createSwStartRouter } from "./routes.js";

const member = (id: string, state: "delivered" | "can start now" | "waits" = "can start now") => ({
  id, intent: id, depends_on: [], state, stop: null, unavailable: null,
});
const campaign = (over: Partial<SwCampaign> = {}): SwCampaign => ({
  id: "first", reason: null, run_active: false, changes: [member("a"), member("b", "waits")], ...over,
});

const READ_AT = "2026-12-01T00:00:00.000Z";

function setup(found: SwCampaign | null, run: { error?: string | null; unread?: string; dataDir?: string; leaves?: boolean } = {}) {
  const startRun = vi.fn(async (request: { worktree: string; folder: string; args: string[] }) => {
    if (run.leaves) mkdirSync(request.folder, { recursive: true });
    return { error: run.error ?? null };
  });
  const reader = {
    refresh: vi.fn(() => Promise.resolve()),
    read: () => ({
      status: run.unread ? undefined : { schema_version: 1, changes: [], campaigns: found ? [found] : [] },
      error: run.unread ?? null,
      readAt: READ_AT,
    }),
  };
  const app = createSwStartRouter({
    getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }) as never,
    hasEntry: () => true, dataDir: run.dataDir ?? "/data", operatorGuard: (_c, next) => next(), busy: new Set(),
    campaigns: reader, startRun, settings: async () => ({ runtimeDefault: "codex" }) as never,
  });
  const post = (members: unknown = ["a", "b"], id = "first") =>
    app.request(`/api/external/projects/p1/sw-campaigns/${id}/start`, { method: "POST", body: JSON.stringify({ members }) });
  const said = async (res: Response) => [res.status, ((await res.json()) as { error?: string }).error];
  return { post, said, startRun, reader };
}

// @covers FR-01.01
describe("Start campaign of a 2.0 project", () => {
  it("starts one `sw campaign` in the main checkout, with the dialog's client, and reads behind the answer", async () => {
    const { post, startRun, reader } = setup(campaign());
    expect((await post()).status).toBe(200);
    expect(startRun).toHaveBeenCalledTimes(1);
    const request = startRun.mock.calls[0][0];
    expect(request.worktree).toBe("/p");
    expect(request.args).toEqual(["-m", "sw", "campaign", "first", "--client", "codex"]);
    expect(request.folder.replace(/\\/g, "/")).toMatch(/^\/data\/sw-campaign-runs\/p1\/first\//);
    await vi.waitFor(() => expect(reader.refresh).toHaveBeenCalledTimes(1));
    expect(reader.refresh.mock.invocationCallOrder[0]).toBeGreaterThan(startRun.mock.invocationCallOrder[0]);
  });

  it.each<[string, SwCampaign, RegExp]>([
    ["running", campaign({ run_active: true }), /^Campaign first is already running$/],
    ["unknown", campaign({ run_active: null }), /cannot tell here whether a run is working on this campaign/],
    ["an older export", campaign({ run_active: undefined }), /cannot tell here/],
    ["delivered", campaign({ changes: [member("a", "delivered"), member("b", "delivered")] }), /already complete/],
    ["an unreadable plan", campaign({ reason: "Campaign first.json: invented" }), /invented/],
  ])("starts nothing when the campaign is %s", async (_name, found, words) => {
    const { post, said, startRun } = setup(found);
    const [status, error] = await said(await post());
    expect(status).toBe(409);
    expect(error).toMatch(words);
    expect(startRun).not.toHaveBeenCalled();
  });

  it.each([[["a"]], [["a", "c"]], [undefined]])("starts nothing when the members shown were %j", async (shown) => {
    const { post, said, startRun } = setup(campaign());
    expect(await said(await post(shown ?? null))).toEqual([409, SW_CAMPAIGN_CHANGED]);
    expect(startRun).not.toHaveBeenCalled();
  });

  it("starts nothing without a kept status", async () => {
    const { post, said, startRun } = setup(campaign(), { unread: "invented failure" });
    expect(await said(await post())).toEqual([409, "Shipwright 2.0 status could not be read: invented failure"]);
    expect(startRun).not.toHaveBeenCalled();
  });

  it("answers before the run has settled, and refuses another tab until it has", async () => {
    let release = () => {};
    const { post, said, startRun } = setup(campaign());
    startRun.mockImplementationOnce(() => new Promise((done) => (release = () => done({ error: null }))));
    expect((await post()).status).toBe(200);
    expect(await said(await post())).toEqual([409, "This campaign is already being started."]);
    release();
    await vi.waitFor(async () => expect((await post()).status).toBe(200));
    expect(startRun).toHaveBeenCalledTimes(2);
  });

  it("keeps why a run did not start as the campaign's last run note", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "sw-campaign-"));
    const { post } = setup(campaign(), { dataDir, error: "python was not found" });
    expect((await post()).status).toBe(200);
    const runs = path.join(dataDir, "sw-campaign-runs", "p1", "first");
    await vi.waitFor(() => expect(swLateNote(runs)).toBe("python was not found"));
    // No run is made up for it.
    expect(swCampaignLastRun(runs)).toBeNull();
    expect(swCampaignRun(campaign(), "claude", { readAt: READ_AT, late: swLateNote(runs) }).swNote).toBe("python was not found");
    // A member that moved since ends it.
    expect(swLateNote(runs, [Date.now() + 1_000])).toBeNull();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("starts nothing when what is left stands on a stop or waits for one, and says which", async () => {
    const found = campaign({
      changes: [{ ...member("a", "under way"), stop: "Which colour?" }, { ...member("b", "waits"), depends_on: ["a"] }],
    });
    const { post, said, startRun } = setup(found);
    expect(await said(await post())).toEqual([409, "a: Which colour?\nb waits for a"]);
    expect(startRun).not.toHaveBeenCalled();
    expect(swCampaignRun(found, "claude")).toEqual({});
  });

  it("releases the campaign when startRun throws", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "sw-campaign-"));
    const { post, startRun } = setup(campaign(), { dataDir });
    startRun.mockRejectedValueOnce(new Error("invented"));
    expect((await post()).status).toBe(200);
    await vi.waitFor(() => expect(swLateNote(path.join(dataDir, "sw-campaign-runs", "p1", "first"))).toBe("invented"));
    expect((await post()).status).toBe(200);
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("does not wait for the read, nor fail with it", async () => {
    const { post, reader } = setup(campaign());
    reader.refresh.mockReturnValueOnce(new Promise<void>(() => {})).mockRejectedValueOnce(new Error("invented"));
    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(200);
  });

  it("counts a run that is newer than the status and has not ended as running", async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), "sw-campaign-"));
    const { post, said, startRun } = setup(campaign(), { dataDir, leaves: true });
    expect((await post()).status).toBe(200);
    expect(await said(await post())).toEqual([409, "Campaign first is already running"]);
    expect(startRun).toHaveBeenCalledTimes(1);
    const last = swCampaignLastRun(path.join(dataDir, "sw-campaign-runs", "p1", "first"));
    expect(swCampaignRun(campaign(), "claude", { last, readAt: READ_AT })).toEqual({ attachedRun: true });
    // a status read after the start decides again
    expect(swCampaignRun(campaign(), "claude", { last, readAt: "2999-01-01T00:00:00.000Z" })).toMatchObject({ swStartable: true });
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("refuses a second click while the first is being started", async () => {
    const { post, startRun } = setup(campaign());
    const answers = await Promise.all([post(), post()]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(startRun).toHaveBeenCalledTimes(1);
  });
});

// @covers FR-01.01
describe("what the campaign view carries", () => {
  const failed = (error: string) => ({ startedAt: 0, ended: { error, endedAt: "2026-12-02T00:00:00Z" } });
  const run = (over: Partial<SwCampaign>, error: string | null = null, activity: number[] = []) =>
    swCampaignRun(campaign(over), "claude", { last: error ? failed(error) : null, activity });

  it("offers a start only when the export says no run works and a member can be taken", () => {
    expect(run({})).toEqual({ swStartable: true, swClient: "claude" });
    expect(run({ run_active: true }, "old")).toEqual({ attachedRun: true });
    expect(run({ run_active: undefined })).toEqual({});
    expect(run({ changes: [member("a", "delivered")] }, "old")).toEqual({});
    expect(run({ changes: [member("a", "under way")] })).toMatchObject({ swStartable: true });
    // a bare branch, and a worktree whose predecessor is not delivered
    expect(run({ changes: [{ ...member("a", "under way"), reason: "Without a worktree" }] })).toEqual({});
    expect(run({ changes: [{ ...member("a", "under way"), depends_on: ["z"] }] })).toEqual({});
  });

  it("names the client in the command for a campaign it cannot tell about", () => {
    const note = swCampaignRun(campaign({ run_active: null }), "codex").swNote;
    expect(note).toMatch(/python -m sw campaign first --client codex$/);
    expect(note).not.toContain("again");
    expect(swCampaignStartRefusal(campaign({ run_active: null }), "claude")).toMatch(/--client claude$/);
  });

  it("says why the last run failed until a member's change has moved", () => {
    const note = { swStartable: true, swClient: "claude", swNote: "The last run stopped: invented" };
    expect(run({}, "invented")).toEqual(note);
    expect(run({}, "invented", [Date.parse("2026-12-01T00:00:00Z")])).toEqual(note);
    expect(run({}, "invented", [Date.parse("2026-12-03T00:00:00Z")])).toEqual({ swStartable: true, swClient: "claude" });
    // The click answers before `sw` can say it.
    expect(run({}, "Campaign first is already running").swNote).toBe("The last run stopped: Campaign first is already running");
  });

  it("counts a delivery as movement, also when the merge came after the last activity", () => {
    const note = (date: string | null) => {
      const change = { id: "a", intent: "a", last_activity: "2026-12-01T00:00:00Z", delivery: date ? { status: "delivered", date, revision: null } : null };
      const status = { schema_version: 1, changes: [change], campaigns: [campaign()] };
      const last = () => ({ startedAt: 0, ended: { error: "Loop exited 3", endedAt: "2026-12-02T00:00:00Z" } });
      return swCampaigns({ status, error: null } as never, "p1", { client: "claude", last })[0].swNote;
    };
    expect(note(null)).toBe("The last run stopped: Loop exited 3");
    expect(note("2026-12-03T00:00:00Z")).toBeUndefined();
  });

  it("takes the client the New change dialog starts with", () => {
    expect(swDefaultClient({} as never)).toBe("claude");
    expect(swDefaultClient({ runtimeDefault: "codex" } as never)).toBe("codex");
    expect(swDefaultClient({ runtimeDefault: "codex", codexAvailability: "claude_only" } as never)).toBe("claude");
    expect(swDefaultClient({ codexAvailability: "codex_only" } as never)).toBe("codex");
  });
});

// @covers FR-01.01
describe("why the last campaign run failed", () => {
  it("takes sw's reason, else the table rows that carry a cause, else the exit code", () => {
    const runs = mkdtempSync(path.join(os.tmpdir(), "sw-campaign-"));
    const add = (stamp: string, log: string, code?: number) => {
      mkdirSync(path.join(runs, stamp));
      writeFileSync(path.join(runs, stamp, "output.log"), log);
      if (code !== undefined) writeFileSync(path.join(runs, stamp, "exit.json"), JSON.stringify({ code }));
    };
    const said = () => swCampaignLastRun(runs)?.ended?.error;
    expect(swCampaignLastRun(runs)).toBeNull();
    add("1", '{"step":"stop","reason":"Plan is missing"}\n', 2);
    expect(said()).toBe("Plan is missing");
    add("2", "  z: noise | before the table\nfirst.json\r\n  a: under way | Which colour?\r\n  b: delivered\r\n  c: waits | Waiting for a\r\n  d: delivered\r\n", 2);
    expect(said()).toBe("a: under way | Which colour?; c: waits | Waiting for a");
    add("2a", "Campaign first: fetch or plan read failed: invented\r\n", 2);
    expect(said()).toBe("Campaign first: fetch or plan read failed: invented");
    add("2b", "noise\nCampaign first.json: invented fault\n  a: waits | Held by campaign plan fault\n  b: delivered\n", 2);
    expect(said()).toBe("Campaign first.json: invented fault; a: waits | Held by campaign plan fault");
    add("3", "first.json\n  a: delivered\n  b: delivered\n", 2);
    expect(said()).toBe("The run ended with exit code 2.");
    add("4", `first.json\n  a: under way | ${"x".repeat(2000)}\n`, 2);
    expect(said()).toHaveLength(500);
    add("5", "working\n");
    expect(swCampaignLastRun(runs)?.ended).toBeNull();
    add("6", "done\n", 0);
    expect(said()).toBeNull();
    rmSync(runs, { recursive: true, force: true });
  });
});
