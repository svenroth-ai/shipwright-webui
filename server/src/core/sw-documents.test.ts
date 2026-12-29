/**
 * @covers FR-01.60
 */
import { describe, expect, it, vi } from "vitest";
import { createSwDocuments, parseCatalogue, swDocId, swDocPath, swDocsBundle } from "./sw-documents.js";
import { createShipsLogDocsRouter } from "../external/shipslog-docs/routes.js";
import { createFileRouter } from "../external/file/routes.js";

const CATALOGUE = JSON.stringify({
  schema_version: 1,
  documents: [
    { id: "change:older", group: "changes", label: "older", date: "2026-12-01" },
    { id: "change:newer", group: "changes", label: "newer", date: "2026-12-02" },
    { id: "capability:CAP-01", group: "requirements", label: "CAP-01", date: "2026-12-01" },
    { id: "decisions", group: "decisions", label: "Decisions in force", date: "2026-12-01" },
    { id: "guide", group: "guidance", label: "Shared guide", date: null },
    { id: "matrix", group: "compliance", label: "Traceability matrix", date: "2026-12-01" },
  ],
  unavailable: [{ id: "change:broken", reason: "Unknown section" }],
});

const ok = (stdout: string) => ({ code: 0, stdout, stderr: "", spawnError: undefined });

function setup(spawn = vi.fn(async (_c: string, args: string[]) => ok(args[3] === "--documents" ? CATALOGUE : "# Text"))) {
  return { spawn, documents: createSwDocuments({ spawn: spawn as never, hasEntry: () => true }) };
}

describe("2.0 documents", () => {
  it("puts the catalogue into the panel's four lists, changes newest first", () => {
    const bundle = swDocsBundle(parseCatalogue(CATALOGUE));
    expect(bundle.requirements.map((r) => r.label)).toEqual(["CAP-01"]);
    expect(bundle.iterateSpecs.map((r) => r.label)).toEqual(["newer", "older", "broken"]);
    expect(bundle.agentDocs.map((r) => r.path)).toEqual(["sw-document:decisions.txt", "sw-document:guide.md"]);
    expect(bundle.compliance.map((r) => r.path)).toEqual(["sw-document:matrix.md"]);
  });

  it("maps a row path back to its ID and no other path", () => {
    expect(swDocId(swDocPath("change:newer"))).toBe("change:newer");
    expect(swDocId(".shipwright/compliance/sbom.md")).toBeNull();
  });

  it("reads only an ID of the catalogue and shares one run between requests", async () => {
    const { spawn, documents } = setup();
    await expect(documents.text("/p", "change:newer")).resolves.toBe("# Text");
    await expect(documents.text("/p", "change:newer")).resolves.toBe("# Text");
    await expect(documents.text("/p", "made-up")).resolves.toBeNull();
    expect(spawn.mock.calls.map((c) => c[1].slice(1))).toEqual([
      ["sw", "show", "--documents"],
      ["sw", "show", "--document=change:newer"],
    ]);
  });

  it("never starts a slow run twice, and reads anew a minute after it finished", async () => {
    let time = 0;
    let finish: (v: unknown) => void = () => {};
    const spawn = vi.fn(() => new Promise((r) => (finish = r)));
    const documents = createSwDocuments({ spawn: spawn as never, hasEntry: () => true, now: () => time });
    const first = documents.bundle("/p");
    time = 300_000;
    const second = documents.bundle("/p");
    expect(spawn).toHaveBeenCalledTimes(1);
    finish(ok(CATALOGUE));
    await Promise.all([first, second]);
    time += 61_000;
    void documents.bundle("/p");
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it("says why a stop happened and tries again the next time", async () => {
    const stop = { code: 2, stdout: '{"step": "stop", "reason": "Document unavailable"}', stderr: "", spawnError: undefined };
    const { spawn, documents } = setup(vi.fn(async () => stop) as never);
    await expect(documents.bundle("/p")).rejects.toThrow("Document unavailable");
    await expect(documents.bundle("/p")).rejects.toThrow("Document unavailable");
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it("runs nothing in a project without sw.py", async () => {
    const spawn = vi.fn();
    const documents = createSwDocuments({ spawn: spawn as never, hasEntry: () => false });
    await expect(documents.bundle("/p")).rejects.toThrow("sw.py");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("serves the list and a document for a 2.0 project only", async () => {
    const version = { value: "2.0" as "1.0" | "2.0" };
    const deps = {
      getProjectById: () => ({ id: "p", name: "P", path: process.cwd(), settings: { shipwrightVersion: version.value } }),
      swDocuments: setup().documents,
    };
    const list = createShipsLogDocsRouter(deps);
    const file = createFileRouter(deps);
    const url = "/api/external/projects/p/file?path=sw-document:change:newer.md";
    const body = (await (await list.request("/api/external/projects/p/shipslog-docs")).json()) as { requirements: unknown[] };
    expect(body.requirements).toHaveLength(1);
    expect(await (await file.request(url)).text()).toBe("# Text");
    expect((await file.request("/api/external/projects/p/file?path=sw-document:made-up.md")).status).toBe(404);
    version.value = "1.0";
    expect((await file.request(url)).status).toBe(404);
  });
});
