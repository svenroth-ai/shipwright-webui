/*
 * GET /api/campaigns/:projectId composed with a campaign WORKTREE (FR-01.33):
 * the main checkout and `.worktrees/campaign-<slug>/` each hold a copy of the
 * campaign, neither is reliably newer, and the loop state + event log say what
 * has actually merged. Real temp trees through the real route.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Campaign } from "../core/campaign-store.js";
import { createCampaignsRoutes } from "./campaigns.js";

const SEGMENTS = [".shipwright", "planning", "iterate", "campaigns"];
const SLUG = "demo";

let workDir: string;
let root: string;

beforeEach(() => {
  workDir = realpathSync(mkdtempSync(path.join(tmpdir(), "campaigns-wt-route-")));
  root = path.join(workDir, "project");
  mkdirSync(root, { recursive: true });
});
afterEach(() => rmSync(workDir, { recursive: true, force: true }));

const wtRoot = (slug = SLUG) => path.join(root, ".worktrees", `campaign-${slug}`);

type Unit = [id: string, status: string];

/** Write campaign.md (table says pending) + status.json + one spec per unit. */
function seedCampaign(base: string, units: Unit[], lifecycle?: string, slug = SLUG): void {
  const dir = path.join(base, ...SEGMENTS, slug);
  mkdirSync(path.join(dir, "sub-iterates"), { recursive: true });
  const rows = units.map(([id]) => `| ${id} | s | Title ${id} | pending |`).join("\n");
  writeFileSync(
    path.join(dir, "campaign.md"),
    `---\ncampaign: ${slug}\n---\n\n## Sub-Iterates\n\n| ID | Slug | Title | Status |\n|---|---|---|---|\n${rows}\n`,
  );
  writeFileSync(
    path.join(dir, "status.json"),
    JSON.stringify({ status: lifecycle, sub_iterates: units.map(([id, status]) => ({ id, slug: "s", status })) }),
  );
  for (const [id] of units) writeFileSync(path.join(dir, "sub-iterates", `${id}-s.md`), "# spec\n");
}

function seedLoop(units: Unit[]): void {
  mkdirSync(path.join(wtRoot(), ".shipwright"), { recursive: true });
  writeFileSync(
    path.join(wtRoot(), ".shipwright", "loop_state.json"),
    JSON.stringify({ kind: "sub_iterate", units: units.map(([id, status]) => ({ id, status })) }),
  );
}

function seedEvents(events: Array<{ id: string; ts?: string; slug?: string }>): void {
  writeFileSync(
    path.join(root, "shipwright_events.jsonl"),
    events
      .map((e) => JSON.stringify({ type: "work_completed", campaign: e.slug ?? SLUG, sub_iterate_id: e.id, ts: e.ts }))
      .join("\n"),
  );
}

async function fetchCampaigns(): Promise<Campaign[]> {
  const app = createCampaignsRoutes({
    getProjectById: () => ({ id: "p1", path: root }),
    lock: async () => async () => {},
  });
  const res = await app.request("/api/campaigns/p1");
  return ((await res.json()) as { campaigns: Campaign[] }).campaigns;
}

const only = async (): Promise<Campaign> => {
  const all = await fetchCampaigns();
  expect(all).toHaveLength(1);
  return all[0];
};
const statuses = (c: Campaign) => c.steps.map((s) => `${s.id}:${s.status}`);

// @covers FR-01.33
describe("campaign worktree merge", () => {
  it("lists units that exist only in the worktree, in worktree order", async () => {
    seedCampaign(root, [["A", "complete"], ["B", "pending"]], "active");
    seedCampaign(wtRoot(), [["A", "complete"], ["N", "pending"], ["B", "pending"]], "active");
    const c = await only();
    expect(c.steps.map((s) => s.id)).toEqual(["A", "N", "B"]);
    expect([c.done, c.total]).toEqual([1, 3]);
    expect(c.steps[1].specPath).toBe(`.worktrees/campaign-${SLUG}/${SEGMENTS.join("/")}/${SLUG}/sub-iterates/N-s.md`);
  });

  it("keeps a unit that only the main copy knows", async () => {
    seedCampaign(root, [["A", "complete"], ["M", "pending"]], "active");
    seedCampaign(wtRoot(), [["A", "complete"]], "active");
    expect((await only()).steps.map((s) => s.id)).toEqual(["A", "M"]);
  });

  it("never takes progress back: the more advanced copy wins per unit", async () => {
    seedCampaign(root, [["A", "complete"], ["B", "failed"], ["C", "pending"]], "active");
    seedCampaign(wtRoot(), [["A", "pending"], ["B", "in_progress"], ["C", "escalated"]], "active");
    expect(statuses(await only())).toEqual(["A:complete", "B:in_progress", "C:escalated"]);
  });

  it("shows a campaign whose folder exists only in the worktree as a real campaign", async () => {
    seedCampaign(wtRoot(), [["A", "complete"], ["B", "pending"]], "draft");
    seedEvents([{ id: "A" }]);
    const c = await only();
    expect(c.derivedFromEvents).toBeFalsy();
    expect(c.status).toBe("active"); // a campaign with a worktree has been started
    expect([c.done, c.total]).toEqual([1, 2]);
  });

  it("leaves a main-only draft a draft", async () => {
    seedCampaign(root, [["A", "pending"]], "draft");
    expect((await only()).status).toBe("draft");
  });

  it("keeps a finished main copy finished when the worktree is stale", async () => {
    seedCampaign(root, [["A", "complete"]], "complete");
    seedCampaign(wtRoot(), [["A", "pending"]], "active");
    const c = await only();
    expect(c.status).toBe("complete");
    expect([c.done, c.total]).toEqual([1, 1]);
  });

  it("reopens a 'complete' copy that does not know an unfinished unit of the other", async () => {
    seedCampaign(root, [["A", "complete"]], "complete");
    seedCampaign(wtRoot(), [["A", "complete"], ["N", "pending"]], "active");
    expect((await only()).status).toBe("active");
  });

  it("does not treat a per-unit worktree as a campaign", async () => {
    seedCampaign(root, [["A", "pending"]], "active");
    mkdirSync(path.join(root, ".worktrees", `campaign-${SLUG}--A`), { recursive: true });
    expect((await only()).slug).toBe(SLUG);
  });
});

// @covers FR-01.33
describe("campaign folder containment", () => {
  it("ignores a worktree slug dir that links elsewhere in the checkout", async () => {
    const parent = path.join(wtRoot(), ...SEGMENTS);
    mkdirSync(parent, { recursive: true });
    seedCampaign(path.join(wtRoot(), "elsewhere"), [["A", "pending"]], "active");
    symlinkSync(path.join(wtRoot(), "elsewhere", ...SEGMENTS, SLUG), path.join(parent, SLUG), "junction");
    expect(await fetchCampaigns()).toEqual([]);
  });
});

// @covers FR-01.33
describe("unit status 'merged'", () => {
  it("counts as complete from status.json", async () => {
    seedCampaign(root, [["A", "merged"], ["B", "pending"]], "active");
    const c = await only();
    expect(statuses(c)).toEqual(["A:complete", "B:pending"]);
    expect(c.nextPending?.id).toBe("B");
  });

  it("counts as complete from the campaign.md table", async () => {
    const dir = path.join(root, ...SEGMENTS, SLUG);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "campaign.md"), "## Sub-Iterates\n\n| ID | Slug | Title | Status |\n|---|---|---|---|\n| A | s | T | merged |\n");
    expect(statuses(await only())).toEqual(["A:complete"]);
  });
});

// @covers FR-01.33
describe("units the loop still holds before merge", () => {
  it.each(["claimed", "running", "built", "reviewed", "merging"])("'%s' is not counted done", async (held) => {
    seedCampaign(root, [["A", "complete"]], "complete");
    seedCampaign(wtRoot(), [["A", "pending"]], "active");
    seedLoop([["A", held]]);
    const c = await only();
    expect(statuses(c)).toEqual(["A:in_progress"]);
    expect(c.done).toBe(0);
    expect(c.status).toBe("active");
    expect(c.nextPending).toBeNull(); // waiting for its merge: nothing to launch
  });

  it.each([["held", "escalated"], ["failed", "failed"]])("'%s' lowers a complete claim to %s", async (held, shown) => {
    seedCampaign(root, [["A", "complete"]], "active");
    seedLoop([["A", held]]);
    expect(statuses(await only())).toEqual([`A:${shown}`]);
  });

  it("the event log (merged PR) beats a loop that was never updated", async () => {
    seedCampaign(root, [["A", "complete"]], "complete");
    seedLoop([["A", "built"]]);
    seedEvents([{ id: "A" }]);
    const c = await only();
    expect(statuses(c)).toEqual(["A:complete"]);
    expect(c.status).toBe("complete");
  });

  it("an explicit 'merged' status beats the loop", async () => {
    seedCampaign(root, [["A", "merged"]], "complete");
    seedLoop([["A", "merging"]]);
    expect(statuses(await only())).toEqual(["A:complete"]);
  });

  const seedAgedHold = (ageHours: number) => {
    mkdirSync(path.join(wtRoot(), ".shipwright"), { recursive: true });
    const started_at = new Date(Date.now() - ageHours * 3_600_000).toISOString();
    writeFileSync(
      path.join(wtRoot(), ".shipwright", "loop_state.json"),
      JSON.stringify({ kind: "sub_iterate", units: [{ id: "A", status: "built", started_at }] }),
    );
  };

  it("a hold past the attach window does not keep the launch buttons disabled", async () => {
    seedCampaign(root, [["A", "complete"]], "active");
    seedAgedHold(48);
    const c = await only();
    expect(statuses(c)).toEqual(["A:in_progress"]);
    expect(c.attachedRun).toBe(false);
  });

  it("'merged' in the table is proof even when status.json only says complete", async () => {
    seedCampaign(root, [["A", "complete"]], "complete");
    const md = path.join(root, ...SEGMENTS, SLUG, "campaign.md");
    writeFileSync(md, readFileSync(md, "utf-8").replace("| pending |", "| merged |"));
    seedLoop([["A", "merging"]]);
    expect(statuses(await only())).toEqual(["A:complete"]);
  });

  it("never offers a unit waiting for its merge as the next one, even if the files say pending", async () => {
    seedCampaign(root, [["A", "pending"], ["B", "pending"]], "active");
    seedAgedHold(48);
    expect((await only()).nextPending?.id).toBe("B");
  });

  it("a hold without a unit timestamp ages by the loop file's last write", async () => {
    seedCampaign(root, [["A", "complete"]], "complete");
    seedLoop([["A", "built"]]);
    const old = new Date(Date.now() - 8 * 86_400_000);
    utimesSync(path.join(wtRoot(), ".shipwright", "loop_state.json"), old, old);
    expect(statuses(await only())).toEqual(["A:complete"]);
  });

  it("an abandoned loop's hold expires after seven days", async () => {
    seedCampaign(root, [["A", "complete"]], "complete");
    seedAgedHold(8 * 24);
    expect(statuses(await only())).toEqual(["A:complete"]);
  });
});

// @covers FR-01.33
describe("events-only campaigns", () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

  it("stays visible while a unit completed within three days", async () => {
    seedEvents([{ id: "A", ts: daysAgo(10) }, { id: "B", ts: daysAgo(2) }]);
    const c = await only();
    expect(c.derivedFromEvents).toBe(true);
    expect(c.eventsQuiet).toBe(false);
  });

  it("is marked quiet after three days without a new completion", async () => {
    seedEvents([{ id: "A", ts: daysAgo(4) }]);
    expect((await only()).eventsQuiet).toBe(true);
  });
});
