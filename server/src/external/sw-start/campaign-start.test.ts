/* "Start campaign" of a 2.0 project through the router: kept snapshot, refusals, one run, the client. Invented ids. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { swCampaignRun, swCampaignRunFailure, swCampaignStartRefusal, swDefaultClient } from "../../core/sw-campaign.js";
import type { SwCampaign } from "../../core/sw-status-types.js";
import { SW_CAMPAIGN_CHANGED } from "./campaign-start.js";
import { createSwStartRouter } from "./routes.js";

const member = (id: string, state: "delivered" | "can start now" | "waits" = "can start now") => ({
  id, intent: id, depends_on: [], state, stop: null, unavailable: null,
});
const campaign = (over: Partial<SwCampaign> = {}): SwCampaign => ({
  id: "first", reason: null, run_active: false, changes: [member("a"), member("b", "waits")], ...over,
});

function setup(found: SwCampaign | null, run: { error?: string | null; unread?: string } = {}) {
  const startRun = vi.fn(async (_request: { worktree: string; folder: string; args: string[] }) => ({ error: run.error ?? null }));
  const reader = {
    refresh: vi.fn(() => Promise.resolve()),
    read: () => ({
      status: run.unread ? undefined : { schema_version: 1, changes: [], campaigns: found ? [found] : [] },
      error: run.unread ?? null,
    }),
  };
  const app = createSwStartRouter({
    getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }) as never,
    hasEntry: () => true, dataDir: "/data", operatorGuard: (_c, next) => next(), busy: new Set(),
    campaigns: reader, startRun, settings: async () => ({ runtimeDefault: "codex" }) as never,
  });
  const post = (members: unknown = ["a", "b"], id = "first") =>
    app.request(`/api/external/projects/p1/sw-campaigns/${id}/start`, { method: "POST", body: JSON.stringify({ members }) });
  const said = async (res: Response) => [res.status, ((await res.json()) as { error?: string }).error];
  return { post, said, startRun, reader };
}

// @covers FR-01.01
describe("Start campaign of a 2.0 project", () => {
  it("starts one `sw campaign` in the main checkout, with the dialog's client, and reads afterwards only", async () => {
    const { post, startRun, reader } = setup(campaign());
    expect((await post()).status).toBe(200);
    expect(startRun).toHaveBeenCalledTimes(1);
    const request = startRun.mock.calls[0][0];
    expect(request.worktree).toBe("/p");
    expect(request.args).toEqual(["-m", "sw", "campaign", "first", "--client", "codex"]);
    expect(request.folder.replace(/\\/g, "/")).toMatch(/^\/data\/sw-campaign-runs\/p1\/first\//);
    expect(reader.refresh).toHaveBeenCalledTimes(1);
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

  it("shows a refusal of sw in its words", async () => {
    const { post, said } = setup(campaign(), { error: "Campaign first is already running" });
    expect(await said(await post())).toEqual([409, "Campaign first is already running"]);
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

  it.each(["startRun", "refresh"] as const)("releases the campaign when %s throws", async (which) => {
    const { post, startRun, reader } = setup(campaign());
    (which === "startRun" ? startRun : reader.refresh).mockRejectedValueOnce(new Error("invented"));
    expect((await post()).status).toBe(500);
    expect((await post()).status).toBe(200);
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
  const run = (over: Partial<SwCampaign>, failed: string | null = null) => swCampaignRun(campaign(over), "claude", () => failed);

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

  it("says why the last run failed, beside the control", () => {
    expect(run({}, "The last run stopped: invented")).toEqual({ swStartable: true, swClient: "claude", swNote: "The last run stopped: invented" });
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
  it("takes sw's reason, else the last line, and forgets it once a newer run works", () => {
    const runs = mkdtempSync(path.join(os.tmpdir(), "sw-campaign-"));
    const add = (stamp: string, log: string, code?: number) => {
      mkdirSync(path.join(runs, stamp));
      writeFileSync(path.join(runs, stamp, "output.log"), log);
      if (code !== undefined) writeFileSync(path.join(runs, stamp, "exit.json"), JSON.stringify({ code }));
    };
    expect(swCampaignRunFailure(runs)).toBeNull();
    add("1", '{"step":"stop","reason":"Campaign first is already running"}\n', 2);
    expect(swCampaignRunFailure(runs)).toBe("The last run stopped: Campaign first is already running");
    add("2", "first.json\n  b: under way | Which colour?\n\n", 2);
    expect(swCampaignRunFailure(runs)).toBe("The last run stopped: b: under way | Which colour?");
    add("3", "x".repeat(2000), 2);
    expect(swCampaignRunFailure(runs)).toHaveLength("The last run stopped: ".length + 500);
    add("4", "working\n");
    expect(swCampaignRunFailure(runs)).toBeNull();
    add("5", "done\n", 0);
    expect(swCampaignRunFailure(runs)).toBeNull();
    rmSync(runs, { recursive: true, force: true });
  });
});
