/* "Start campaign" of a 2.0 project through the router: fresh read, refusals, one run, the client. Invented ids. */
import { describe, expect, it, vi } from "vitest";

import { swCampaignRun, swDefaultClient } from "../../core/sw-campaign.js";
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
  let release = () => {};
  const startRun = vi.fn(async (_request: { worktree: string; folder: string; args: string[] }) => ({ error: run.error ?? null }));
  const reader = {
    refresh: vi.fn(() => Promise.resolve()),
    read: () => ({ status: { schema_version: 1, changes: [], campaigns: found ? [found] : [] }, error: run.unread ?? null }),
  };
  const app = createSwStartRouter({
    getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }) as never,
    hasEntry: () => true, dataDir: "/data", operatorGuard: (_c, next) => next(), busy: new Set(),
    campaigns: reader, startRun, settings: async () => ({ runtimeDefault: "codex" }) as never,
  });
  const post = (members: unknown = ["a", "b"], id = "first") =>
    app.request(`/api/external/projects/p1/sw-campaigns/${id}/start`, { method: "POST", body: JSON.stringify({ members }) });
  const said = async (res: Response) => [res.status, ((await res.json()) as { error?: string }).error];
  return { post, said, startRun, reader, release };
}

// @covers FR-01.01
describe("Start campaign of a 2.0 project", () => {
  it("starts one `sw campaign` in the main checkout, with the dialog's client, and reads again", async () => {
    const { post, startRun, reader } = setup(campaign());
    expect((await post()).status).toBe(200);
    expect(startRun).toHaveBeenCalledTimes(1);
    const request = startRun.mock.calls[0][0];
    expect(request.worktree).toBe("/p");
    expect(request.args).toEqual(["-m", "sw", "campaign", "first", "--client", "codex"]);
    expect(request.folder.replace(/\\/g, "/")).toMatch(/^\/data\/sw-campaign-runs\/p1\/first\//);
    expect(reader.refresh).toHaveBeenCalledTimes(2);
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

  it("starts nothing without a fresh read", async () => {
    const { post, said, startRun } = setup(campaign(), { unread: "invented failure" });
    expect(await said(await post())).toEqual([409, "Shipwright 2.0 status could not be read: invented failure"]);
    expect(startRun).not.toHaveBeenCalled();
  });

  it("shows a refusal of sw in its words", async () => {
    const { post, said } = setup(campaign(), { error: "Campaign first is already running" });
    expect(await said(await post())).toEqual([409, "Campaign first is already running"]);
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
  it("offers a start only when the export says no run works and something is left", () => {
    expect(swCampaignRun(campaign())).toEqual({ swStartable: true });
    expect(swCampaignRun(campaign({ run_active: true }))).toEqual({ attachedRun: true });
    expect(swCampaignRun(campaign({ run_active: null })).swNote).toMatch(/python -m sw campaign first$/);
    expect(swCampaignRun(campaign({ run_active: undefined }))).toEqual({});
    expect(swCampaignRun(campaign({ changes: [member("a", "delivered")], run_active: true }))).toEqual({});
  });

  it("takes the client the New change dialog starts with", () => {
    expect(swDefaultClient({} as never)).toBe("claude");
    expect(swDefaultClient({ runtimeDefault: "codex" } as never)).toBe("codex");
    expect(swDefaultClient({ runtimeDefault: "codex", codexAvailability: "claude_only" } as never)).toBe("claude");
    expect(swDefaultClient({ codexAvailability: "codex_only" } as never)).toBe("codex");
  });
});
