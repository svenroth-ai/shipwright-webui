/**
 * @covers FR-01.03
 * A project whose Shipwright settings moved to `.shipwright/config/` (release 0.38.0) and one that
 * still keeps them at the project root both reach the Command Center as adopted — through the real
 * server and the real projects API. The signpost a migrated project leaves at the root is not settings.
 */
import { test, expect } from "@playwright/test";

import { apiUrl } from "../helpers/env";
import { cleanupProject, seedProject, type SeededProject } from "../helpers/fixtures";

const RUN = JSON.stringify({ schema_version: 2, status: "complete", iterate_history: [] });
const STUB = "SHIPWRIGHT-POINTER/1\nThe Shipwright run config of this project moved to .shipwright/config/.\n";

let seeded: SeededProject[] = [];

async function adoptedFlags(request: Parameters<typeof seedProject>[0]): Promise<Record<string, boolean>> {
  const res = await request.get(apiUrl("/api/projects"));
  expect(res.ok()).toBeTruthy();
  const rows = ((await res.json()) as { data: Array<{ id: string; adopted?: boolean }> }).data;
  return Object.fromEntries(rows.map((r) => [r.id, r.adopted === true]));
}

// @covers FR-01.03
test.describe("Shipwright settings at the old and the new place", () => {
  // @covers FR-01.03
  test.afterEach(async ({ request }) => {
    for (const p of seeded) await cleanupProject(request, p);
    seeded = [];
  });

  // @covers FR-01.03
  test("a project is adopted with its run config at the root, at the new place, and behind a signpost", async ({ request }) => {
    const mk = async (name: string, files: Record<string, string>) => {
      const p = await seedProject(request, { name, files });
      seeded.push(p);
      return p;
    };
    const atRoot = await mk("cfg-root", { "shipwright_run_config.json": RUN });
    const atNew = await mk("cfg-new", { ".shipwright/config/shipwright_run_config.json": RUN });
    const migrated = await mk("cfg-migrated", { "shipwright_run_config.json": STUB, ".shipwright/config/shipwright_run_config.json": RUN });
    const none = await mk("cfg-none", {});

    const flags = await adoptedFlags(request);
    expect(flags[atRoot.projectId], "root place").toBe(true);
    expect(flags[atNew.projectId], "new place").toBe(true);
    expect(flags[migrated.projectId], "new place behind the signpost").toBe(true);
    expect(flags[none.projectId], "no run config").toBe(false);
  });
});
