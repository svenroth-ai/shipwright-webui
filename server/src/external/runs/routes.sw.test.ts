/* GET .../runs of a Shipwright 2.0 project: from the status snapshot, never from the 1.0 run log. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createRunsRouter } from "./routes.js";
import type { SwSnapshot } from "../../core/sw-status-reader.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";

let repo = "";
beforeAll(() => {
  repo = mkdtempSync(path.join(os.tmpdir(), "sw-runs-"));
  writeFileSync(path.join(repo, "sw.py"), "");
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

const delivered = {
  id: "shipped",
  intent: "Ship it",
  delivery: { status: "delivered", date: "2026-12-20T10:00:00Z", revision: "abc" },
};

function ask(snapshot: SwSnapshot) {
  const oldLog = vi.fn();
  const app = createRunsRouter({
    getProjectById: () => ({ id: "p", path: repo, settings: { shipwrightVersion: "2.0" } }) as ExternalRouteProjectView,
    readRunData: oldLog,
    swReader: { read: () => snapshot },
  });
  return { app, oldLog };
}
const status = { schema_version: 1, changes: [delivered] } as unknown as SwSnapshot["status"];

describe("runs of a 2.0 project", () => {
  // @covers FR-01.60
  it("lists the delivered changes, a kept status too", async () => {
    for (const error of [null, "later read failed"]) {
      const { app, oldLog } = ask({ status, error });
      const body = (await (await app.request("/api/external/projects/p/runs")).json()) as { runs: { runId: string }[] };
      expect(body.runs.map((r) => r.runId)).toEqual(["shipped"]);
      expect(oldLog).not.toHaveBeenCalled();
    }
  });

  // @covers FR-01.59
  it("says it is still reading instead of claiming no runs for good", async () => {
    const res = await ask({ status: null, error: null }).app.request("/api/external/projects/p/runs");
    expect(await res.json()).toMatchObject({ status: "ok", runs: [], swPending: true });
  });

  // @covers FR-01.59
  it("fails like an unreadable log when no read succeeded", async () => {
    const res = await ask({ status: null, error: "boom" }).app.request("/api/external/projects/p/runs");
    expect(res.status).toBe(503);
  });
});
