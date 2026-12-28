import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { registerWorkReviewsRoutes } from "../org-work-reviews.js";
import { registerApprovalRoutes } from "../org-approvals.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import type { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { leadsRoot, output, item, write, post } from "./org-approvals.fixtures.js";

const version = { kind: "file", sha256: "a".repeat(64), bytes: 24 };
function fixture() {
  write({ outputs: { "out-1": output({ version }) }, items: { "item-1": item() } });
  const app = new Hono();
  const run = vi.fn<typeof runLeadwrightOperatorCli>();
  const deps = {
    leadsRoot,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: "C:/synthetic/lw",
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    runOperatorCli: run,
  };
  registerWorkReviewsRoutes(app, deps);
  registerApprovalRoutes(app, deps);
  return { app, run };
}

// @covers FR-01.87
describe("versioned Inbox entry points", () => {
  it("reads only the state-bound version and exposes integrity without source paths", async () => {
    const { app, run } = fixture();
    run.mockResolvedValueOnce({
      kind: "ok",
      reply: {
        contractVersion: 2,
        ok: true,
        command: "output status",
        id: "out-1",
        output: { version, ref: "private/path" },
        integrity: "current",
        usable: false,
      },
    });
    const res = await post(app, "/api/org/items/item-1/output-version");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ integrity: "current", usable: false, sha256: version.sha256 });
    expect(run).toHaveBeenCalledWith(
      "C:/synthetic/lw",
      ["output", "status", "out-1"],
      expect.objectContaining({ requiredOutputVersion: 1, requiredCommandUsage: "output status <id>" }),
    );
    run.mockResolvedValueOnce({
      kind: "ok",
      reply: {
        contractVersion: 2,
        ok: true,
        command: "output status",
        id: "out-1",
        output: { version: { ...version, sha256: "b".repeat(64) } },
        integrity: "current",
        usable: false,
      },
    });
    expect((await post(app, "/api/org/items/item-1/output-version")).status).toBe(502);
    expect((await post(app, "/api/org/items/nonexistent/output-version")).status).toBe(404);
  });

  it("requires the new backend for a versioned approval and forwards only checked failure reasons", async () => {
    const { app, run } = fixture();
    run.mockResolvedValueOnce({
      kind: "refused",
      exit: "conflict",
      reply: {
        contractVersion: 2,
        ok: false,
        command: "item approve",
        error: { code: "conflict", message: "Blocked", reason: "output-review-required" },
      },
    });
    const response = await post(app, "/api/org/items/item-1/approve", { rev: 1 });
    expect(response.status).toBe(412);
    expect(await response.json()).toMatchObject({ reason: "output-review-required" });
    expect(run).toHaveBeenCalledWith(
      "C:/synthetic/lw",
      ["item", "approve", "item-1", "--if-match", "1"],
      expect.objectContaining({ requiredOutputVersion: 1 }),
    );
  });
});
