import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSwDocumentStore } from "./sw-document-store.js";
import { createSwDocuments } from "./sw-documents.js";
import { createSwFreshnessRouter } from "../external/sw-freshness/routes.js";

const catalogueOf = (...ids: string[]) =>
  JSON.stringify({
    schema_version: 1,
    documents: ids.map((id) => ({ id, group: "changes", label: id, date: "2026-12-01" })),
  });
const ok = (stdout: string) => ({ code: 0, stdout, stderr: "", spawnError: undefined });
const failed = { code: 1, stdout: "", stderr: "broke", spawnError: undefined };

/** A spawn whose answers the test hands out one by one. */
function held() {
  const waiting: Array<(value: unknown) => void> = [];
  const spawn = vi.fn((_command: string, _args: string[]) => new Promise((resolve) => waiting.push(resolve)));
  const answer = async (value: unknown) => {
    waiting.shift()?.(value);
    await new Promise((r) => setImmediate(r));
  };
  return { spawn, answer };
}

// @covers FR-01.59
// @covers FR-01.60
describe("2.0 documents kept across restarts", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), "sw-docs-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const server = (spawn: unknown, now?: () => number) =>
    createSwDocuments({ spawn: spawn as never, hasEntry: () => true, now, store: createSwDocumentStore(dir) });
  const titles = async (documents: ReturnType<typeof createSwDocuments>) =>
    (await documents.bundle("/p")).iterateSpecs.map((r) => r.label);
  const fill = async (...ids: string[]) => {
    const { spawn, answer } = held();
    const first = server(spawn).bundle("/p");
    await answer(ok(catalogueOf(...ids)));
    await first;
    // The write behind the answer.
    await vi.waitFor(() => expect(createSwDocumentStore(dir).load("/p", ["show", "--documents"])).not.toBeNull());
  };

  it("serves the kept list at once after a restart, then the fresh one", async () => {
    await fill("change:old");
    const { spawn, answer } = held();
    const documents = server(spawn);
    expect(documents.kept("/p")).toBe(true);
    await expect(titles(documents)).resolves.toEqual(["change:old"]);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(documents.kept("/p")).toBe(true);
    await answer(ok(catalogueOf("change:new")));
    expect(documents.kept("/p")).toBe(false);
    await expect(titles(documents)).resolves.toEqual(["change:new"]);
  });

  it("keeps the last good list when the fresh read fails or has another shape", async () => {
    await fill("change:old");
    let time = 0;
    const { spawn, answer } = held();
    const documents = server(spawn, () => time);
    await titles(documents);
    await answer(failed);
    await expect(titles(documents)).resolves.toEqual(["change:old"]);
    expect(documents.kept("/p")).toBe(false);
    expect(spawn).toHaveBeenCalledTimes(1);
    time = 61_000;
    await titles(documents);
    await answer(ok('{"schema_version": 2}'));
    await expect(titles(documents)).resolves.toEqual(["change:old"]);
  });

  it("ignores a kept list of another shape and a broken file", async () => {
    await createSwDocumentStore(dir).save("/p", ["show", "--documents"], '{"schema_version": 2}', "2026-12-01T00:00:00Z");
    const { spawn, answer } = held();
    const documents = server(spawn);
    expect(documents.kept("/p")).toBe(false);
    const list = titles(documents);
    await answer(ok(catalogueOf("change:new")));
    await expect(list).resolves.toEqual(["change:new"]);
  });

  it("waits for the running read when the kept list does not know a document", async () => {
    await fill("change:old");
    const { spawn, answer } = held();
    const text = server(spawn).text("/p", "change:new");
    await new Promise((r) => setImmediate(r));
    await answer(ok(catalogueOf("change:old", "change:new")));
    await answer(ok("# New"));
    await expect(text).resolves.toBe("# New");
  });

  it("drops the files of a forgotten project, and a running read writes none back", async () => {
    await fill("change:old");
    const store = createSwDocumentStore(dir);
    const { spawn, answer } = held();
    const documents = server(spawn);
    await titles(documents);
    documents.forget("/p");
    await vi.waitFor(() => expect(store.load("/p", ["show", "--documents"])).toBeNull());
    await answer(ok(catalogueOf("change:late")));
    await new Promise((r) => setTimeout(r, 50));
    expect(store.load("/p", ["show", "--documents"])).toBeNull();
  });

  it("primes the list, the grade and the two reports one after another", async () => {
    const spawn = vi.fn(async (_c: string, args: string[]) =>
      ok(args.includes("--documents") ? catalogueOf("audit", "matrix", "change:a") : "{}"),
    );
    const documents = server(spawn);
    documents.prime("/p", () => true);
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(4));
    expect(spawn.mock.calls.map((c) => c[1].slice(1).join(" "))).toEqual([
      "sw show --documents",
      "sw grade --json",
      "sw show --document=audit",
      "sw show --document=matrix",
    ]);
  });

  it("names the 2.0 projects that still show kept results", async () => {
    const app = createSwFreshnessRouter({
      getKnownProjectIds: () => new Set(["a", "b"]),
      getProjectById: (id) => ({
        id,
        name: id,
        path: `/${id}`,
        settings: { shipwrightVersion: id === "a" ? "2.0" : "1.0" },
      }),
      hasEntry: () => true,
      status: { kept: () => true },
      documents: { kept: () => false },
    });
    const body = await (await app.request("/api/external/sw-freshness")).json();
    expect(body).toEqual({ status: ["a"], documents: [] });
  });
});
