/*
 * external/compliance/routes.ts — read-only observer of
 * `<project.path>/.shipwright/compliance/dashboard.md`.
 *
 * Owns: GET /api/external/projects/:projectId/compliance
 *       GET /api/external/projects/:projectId/intent-report  (intent pyramid U9a)
 *
 * For a Shipwright 2.0 project the grade comes from `sw grade` (core/sw-grade.ts).
 *
 * WebUI never writes the dashboard (CLAUDE.md rule 12 spirit — the
 * shipwright-compliance plugin owns every mutation). No POST/PATCH/PUT/DELETE
 * handler exists; Hono 404s undeclared method-on-known-path.
 *
 * Response shapes (discriminated on `status`):
 *   { status: "ok", grade, score, verdict, generatedAt,
 *     controlVerdictMarkdown, ciSecurityMarkdown }
 *   { status: "missing" }
 *   { status: "invalid", reason }
 *
 * The intent-report route serves `.shipwright/compliance/intent-report.json`
 * (the dashboard's page one as data) as a discriminated union on `status`:
 *   { status: "ok", report } | { status: "not_applicable" } |
 *   { status: "newer", reportVersion } | { status: "invalid", reason }
 * Read-only too: no write handler.
 *
 * The grade + verdict feed the badge/tooltip; the two markdown slices feed the
 * detail modal (rendered client-side with react-markdown + remark-gfm).
 */

import { Hono } from "hono";

import {
  readCompliance as defaultReadCompliance,
  type ComplianceReadResult,
} from "../../core/compliance-reader.js";
import {
  readIntentReport as defaultReadIntentReport,
  type IntentReportReadResult,
} from "../../core/intent-report-reader.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import { isSwProject } from "../../core/sw-board.js";
import { getSharedSwDocuments, type SwDocuments } from "../../core/sw-documents.js";
import { parseSwGrade, SW_GRADE_ARGS } from "../../core/sw-grade.js";

export interface ComplianceRouterDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  readCompliance?: (projectPath: string) => Promise<ComplianceReadResult>;
  readIntentReport?: (projectPath: string) => Promise<IntentReportReadResult>;
  swDocuments?: Pick<SwDocuments, "read"> & Partial<Pick<SwDocuments, "failure">>;
}

export function createComplianceRouter(deps: ComplianceRouterDeps): Hono {
  const app = new Hono();
  const { getProjectById } = deps;
  const reader =
    deps.readCompliance ?? ((p: string) => defaultReadCompliance(p));
  const intentReader =
    deps.readIntentReport ?? ((p: string) => defaultReadIntentReport(p));

  const swGrade = async (projectPath: string): Promise<ComplianceReadResult & { refreshError?: string }> => {
    try {
      const documents = deps.swDocuments ?? getSharedSwDocuments();
      const result = parseSwGrade(await documents.read(projectPath, SW_GRADE_ARGS, true));
      const refreshError = documents.failure?.(projectPath, SW_GRADE_ARGS);
      return refreshError ? { ...result, refreshError } : result;
    } catch (err) {
      return { status: "invalid", reason: (err as Error).message };
    }
  };

  app.get("/api/external/projects/:projectId/compliance", async (c) => {
    const projectId = c.req.param("projectId");
    const project = getProjectById?.(projectId);
    if (!project) {
      return c.json({ error: "project_not_found", projectId }, 404);
    }
    if (!project.path) {
      return c.json({ error: "project_path_unavailable", projectId }, 400);
    }

    const result = await (isSwProject(project) ? swGrade(project.path) : reader(project.path));
    if (result.status === "ok") {
      const refreshError = "refreshError" in result ? result.refreshError : undefined;
      return c.json({ status: "ok", ...result.data, ...(refreshError ? { refreshError } : {}) });
    }
    if (result.status === "missing") {
      return c.json({ status: "missing" });
    }
    return c.json({ status: "invalid", reason: result.reason });
  });

  app.get("/api/external/projects/:projectId/intent-report", async (c) => {
    const projectId = c.req.param("projectId");
    const project = getProjectById?.(projectId);
    if (!project) return c.json({ error: "project_not_found", projectId }, 404);
    if (!project.path) return c.json({ error: "project_path_unavailable", projectId }, 400);
    return c.json(isSwProject(project) ? { status: "not_applicable" as const } : await intentReader(project.path));
  });

  return app;
}
