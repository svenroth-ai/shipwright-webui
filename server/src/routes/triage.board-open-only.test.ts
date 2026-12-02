/*
 * GET /api/triage/:projectId — open-only by default.
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * The Triage board shows only `triage` + `snoozed` items. On a mature project
 * dismissed/promoted history was ~99 % of the response (2.4 MB, polled every
 * 30 s). The route now returns only board-visible items unless the caller asks
 * for `?status=all`. Counts are unaffected (they already count open items).
 */
import { afterEach, describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";

import { type Harness, makeHarness, appendLine, TRIAGE_HEADER } from "./_triage-api-harness.js";

function status(id: string, newStatus: string, extra = ""): string {
  return `{"event":"status","id":"${id}","ts":"2026-06-02T00:00:00Z","newStatus":"${newStatus}","by":"manualReview","reason":null,"promotedTaskId":null${extra}}`;
}

describe("triage board read — open items only", () => {
  const harnesses: Harness[] = [];
  afterEach(() => {
    for (const h of harnesses.splice(0)) h.cleanup();
  });

  async function seeded(): Promise<Harness> {
    const h = await makeHarness();
    harnesses.push(h);
    writeFileSync(
      h.triagePath,
      [
        TRIAGE_HEADER,
        appendLine("trg-open0001"),
        appendLine("trg-dism0001"),
        appendLine("trg-prom0001"),
        appendLine("trg-park0001"),
        status("trg-dism0001", "dismissed"),
        status("trg-prom0001", "promoted"),
        status("trg-park0001", "snoozed", ',"revisitAt":"2099-01-01"'),
      ].join("\n") + "\n",
    );
    return h;
  }

  // @covers FR-01.30
  it("returns only triage + snoozed items by default", async () => {
    const h = await seeded();
    const body = await (await h.app.request("/api/triage/proj-a")).json();
    const byId = Object.fromEntries(
      (body.items as Array<{ id: string; status: string }>).map((i) => [i.id, i.status]),
    );
    expect(byId).toEqual({ "trg-open0001": "triage", "trg-park0001": "snoozed" });
  });

  // @covers FR-01.30
  it("?status=all still returns the full history", async () => {
    const h = await seeded();
    const body = await (await h.app.request("/api/triage/proj-a?status=all")).json();
    expect((body.items as unknown[]).length).toBe(4);
  });

  // @covers FR-01.30
  it("the open-only payload is a small fraction of the full one", async () => {
    const h = await makeHarness();
    harnesses.push(h);
    const lines = [TRIAGE_HEADER, appendLine("trg-open0001")];
    for (let i = 0; i < 200; i++) {
      const id = `trg-h${String(i).padStart(7, "0")}`;
      lines.push(appendLine(id, "drift", "x".repeat(2000)), status(id, "dismissed"));
    }
    writeFileSync(h.triagePath, lines.join("\n") + "\n");
    const open = await (await h.app.request("/api/triage/proj-a")).text();
    const all = await (await h.app.request("/api/triage/proj-a?status=all")).text();
    expect(open.length * 20).toBeLessThan(all.length);
  });
});
