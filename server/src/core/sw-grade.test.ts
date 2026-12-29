import { describe, expect, it, vi } from "vitest";
import { parseSwGrade, SW_GRADE_ARGS } from "./sw-grade.js";
import { createSwDocuments, parseCatalogue, swDocsBundle } from "./sw-documents.js";
import { createComplianceRouter } from "../external/compliance/routes.js";
import { createRunsRouter } from "../external/runs/routes.js";

const REPORT = {
  gradeable: true,
  grade: "B",
  score: 89.7,
  verdict: "Controlled, minor gaps.",
  reasons: ["Limit at 89: Expected controls are unmeasured: Security."],
  dimensions: [
    { id: "test_health", name: "Test health", score: 1, reason: "3 of 3 tests passed." },
    { id: "security", name: "Security", score: null, reason: "Not measured." },
  ],
  limitation: "Visible controls only.",
};

const sw = { id: "p", name: "P", path: "/p", settings: { shipwrightVersion: "2.0" as const } };

// @covers FR-01.59
describe("2.0 grade", () => {
  it("fills the panel and leaves an unmeasured dimension without a bar", () => {
    const result = parseSwGrade(JSON.stringify(REPORT));
    expect(result).toMatchObject({ status: "ok", data: { grade: "B", score: 89, verdict: "Controlled, minor gaps." } });
    expect(result.status === "ok" && result.data.dimensions.map((d) => [d.label, d.pct])).toEqual([
      ["Test health", 100],
      ["Security", null],
    ]);
  });

  it("is missing when nothing could be measured, and invalid for another shape", () => {
    expect(parseSwGrade('{"gradeable": false, "grade": null}')).toEqual({ status: "missing" });
    expect(parseSwGrade('{"changes": []}')).toMatchObject({ status: "invalid" });
    expect(parseSwGrade("x")).toMatchObject({ status: "invalid" });
  });

  it("asks sw for a 2.0 project and reads no 1.0 dashboard", async () => {
    const readCompliance = vi.fn();
    const read = vi.fn(async () => JSON.stringify(REPORT));
    const app = createComplianceRouter({ getProjectById: () => sw, readCompliance, swDocuments: { read } });
    const body = await (await app.request("/api/external/projects/p/compliance")).json();
    expect(body).toMatchObject({ status: "ok", grade: "B" });
    expect(read).toHaveBeenCalledWith("/p", SW_GRADE_ARGS, true);
    expect(readCompliance).not.toHaveBeenCalled();
  });

  it("shows no 1.0 runs for a 2.0 project", async () => {
    const readRunData = vi.fn();
    const app = createRunsRouter({ getProjectById: () => sw, readRunData });
    expect(await (await app.request("/api/external/projects/p/runs")).json()).toMatchObject({ runs: [], gradeTrend: [] });
    expect(await (await app.request("/api/external/projects/p/grade-trend")).json()).toMatchObject({ gradeTrend: [] });
    expect(await (await app.request("/api/external/projects/p/runs/x")).json()).toMatchObject({ run: null });
    expect(readRunData).not.toHaveBeenCalled();
  });
});

// @covers FR-01.59
describe("a polled 2.0 read", () => {
  it("keeps its failure for a minute instead of starting a process per poll", async () => {
    let time = 0;
    const spawn = vi.fn(async () => ({ code: 2, stdout: '{"step": "stop", "reason": "no"}', stderr: "" }));
    const documents = createSwDocuments({ spawn: spawn as never, hasEntry: () => true, now: () => time });
    await expect(documents.read("/p", SW_GRADE_ARGS, true)).rejects.toThrow("no");
    await expect(documents.read("/p", SW_GRADE_ARGS, true)).rejects.toThrow("no");
    expect(spawn).toHaveBeenCalledTimes(1);
    time += 61_000;
    await expect(documents.read("/p", SW_GRADE_ARGS, true)).rejects.toThrow("no");
    expect(spawn).toHaveBeenCalledTimes(2);
  });
});

// @covers FR-01.59
describe("unavailable 2.0 documents", () => {
  it("stay listed in their group; an entry naming no document does not", () => {
    const unavailable = ["capability:CAP-02", "intent", "audit", "project documents", "open changes"].map((id) => ({ id }));
    const bundle = swDocsBundle(parseCatalogue(JSON.stringify({ schema_version: 1, documents: [], unavailable })));
    expect(bundle.requirements.map((r) => r.label)).toEqual(["CAP-02", "Intent"]);
    expect(bundle.compliance.map((r) => r.label)).toEqual(["Audit report"]);
    expect([...bundle.agentDocs, ...bundle.iterateSpecs]).toEqual([]);
  });
});
