/*
 * GET /api/external/projects/:projectId/intent-report (intent pyramid U9a),
 * served by the compliance router. The four read states are covered by
 * core/intent-report-reader.test.ts; this locks the HTTP boundary: status
 * codes and the pass-through envelope.
 */

import { describe, it, expect, vi } from "vitest";
import { Hono } from "hono";

import { createComplianceRouter } from "./compliance/routes.js";
import type { ExternalRouteProjectView } from "./_shared/helpers.js";
import type { IntentReportReadResult } from "../core/intent-report-reader.js";

function makeApp(
  project: ExternalRouteProjectView | null,
  reader: (p: string) => Promise<IntentReportReadResult> = async () => ({ status: "not_applicable" }),
): Hono {
  const app = new Hono();
  app.route(
    "/",
    createComplianceRouter({
      getProjectById: (id) => (project && id === project.id ? project : undefined),
      readIntentReport: reader,
    }),
  );
  return app;
}

// @covers FR-01.59
describe("compliance router - GET /api/external/projects/:projectId/intent-report", () => {
  it("404 project_not_found", async () => {
    const res = await makeApp(null).request("/api/external/projects/p-test/intent-report");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe("project_not_found");
  });

  it("400 project_path_unavailable when the path is empty", async () => {
    const res = await makeApp({ id: "p-test", name: "t", path: "" }).request("/api/external/projects/p-test/intent-report");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("project_path_unavailable");
  });

  it("200 passes each reader state through unchanged, reading the project's own path", async () => {
    const reader = vi.fn(async (): Promise<IntentReportReadResult> => ({ status: "newer", reportVersion: 7 }));
    const res = await makeApp({ id: "p-test", name: "t", path: "/some/project" }, reader).request(
      "/api/external/projects/p-test/intent-report",
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "newer", reportVersion: 7 });
    expect(reader).toHaveBeenCalledWith("/some/project");
  });

  it("200 passes ok and invalid through with their full body", async () => {
    const ok = { status: "ok", report: { reportVersion: 1 } } as unknown as IntentReportReadResult;
    for (const result of [ok, { status: "invalid", reason: "bad" } as IntentReportReadResult]) {
      const res = await makeApp({ id: "p-test", name: "t", path: "/p" }, async () => result).request(
        "/api/external/projects/p-test/intent-report",
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(result);
    }
  });

  it("200 not_applicable for a project without a report", async () => {
    const res = await makeApp({ id: "p-test", name: "t", path: "/p" }).request("/api/external/projects/p-test/intent-report");
    expect(await res.json()).toEqual({ status: "not_applicable" });
  });
});