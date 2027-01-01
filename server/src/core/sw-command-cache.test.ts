import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSwKeptStore } from "./sw-kept-store.js";
import { createSwDocuments } from "./sw-documents.js";
import { createFileRouter } from "../external/file/routes.js";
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
  // A read's write behind the answer can still land while the folder goes (ENOTEMPTY).
  afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

  const server = (spawn: unknown, now?: () => number) =>
    createSwDocuments({ spawn: spawn as never, hasEntry: () => true, now, store: createSwKeptStore(dir) });
  const titles = async (documents: ReturnType<typeof createSwDocuments>) =>
    (await documents.bundle("/p")).iterateSpecs.map((r) => r.label);
  const fill = async (...ids: string[]) => {
    const { spawn, answer } = held();
    const first = server(spawn).bundle("/p");
    await answer(ok(catalogueOf(...ids)));
    await first;
    // The write behind the answer.
    await vi.waitFor(() => expect(createSwKeptStore(dir).load("/p", ["show", "--documents"])).not.toBeNull());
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
    expect(documents.kept("/p")).toBe(true);
    expect(documents.failure("/p", ["show", "--documents"])).toBe("broke");
    expect(spawn).toHaveBeenCalledTimes(1);
    time = 61_000;
    await titles(documents);
    await answer(ok('{"schema_version": 2}'));
    await expect(titles(documents)).resolves.toEqual(["change:old"]);
    expect(documents.failure("/p", ["show", "--documents"])).toContain("expected shape");
    expect(documents.kept("/p")).toBe(true);
    time = 122_000;
    expect(documents.kept("/p")).toBe(true); // asking again for the line retries the failed read
    await new Promise((r) => setImmediate(r));
    await answer(ok(catalogueOf("change:new")));
    expect(documents.kept("/p")).toBe(false);
    expect(documents.failure("/p", ["show", "--documents"])).toBeNull();
  });

  it("ignores a kept list of another shape and a broken file", async () => {
    await createSwKeptStore(dir).save("/p", ["show", "--documents"], '{"schema_version": 2}', "2026-12-01T00:00:00Z");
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
    const store = createSwKeptStore(dir);
    const { spawn, answer } = held();
    const documents = server(spawn);
    await titles(documents);
    documents.forget("/p");
    await vi.waitFor(() => expect(store.load("/p", ["show", "--documents"])).toBeNull());
    await answer(ok(catalogueOf("change:late")));
    await new Promise((r) => setTimeout(r, 50));
    expect(store.load("/p", ["show", "--documents"])).toBeNull();
  });

  it("ignores a kept file that is no JSON", async () => {
    await fill("change:old");
    const folder = path.join(dir, readdirSync(dir)[0]);
    writeFileSync(path.join(folder, readdirSync(folder)[0]), "{broken");
    const { spawn, answer } = held();
    const list = titles(server(spawn));
    await answer(ok(catalogueOf("change:new")));
    await expect(list).resolves.toEqual(["change:new"]);
  });

  it("counts any kept document until its own read worked, after the list is fresh", async () => {
    const store = createSwKeptStore(dir);
    await fill("audit");
    await store.save("/p", ["grade", "--json"], '{"gradeable": false}', "2026-12-01T00:00:00Z");
    await store.save("/p", ["show", "--document=audit"], "old audit", "2026-12-01T00:00:00Z");
    const { spawn, answer } = held();
    const documents = server(spawn);
    documents.prime("/p", () => true);
    await new Promise((r) => setImmediate(r));
    await answer(ok(catalogueOf("audit")));
    expect(documents.keptParts("/p")).toEqual({ catalogue: false, grade: true });
    expect(documents.kept("/p")).toBe(true);
    await answer(ok('{"gradeable": false}'));
    expect(documents.keptParts("/p")).toEqual({ catalogue: false, grade: false });
    expect(documents.kept("/p")).toBe(true); // the audit is still the kept one
    await answer(ok("new audit"));
    expect(documents.kept("/p")).toBe(false);
  });

  it("says why a document cannot be read again instead of showing the older text", async () => {
    await fill("change:old");
    await createSwKeptStore(dir).save("/p", ["show", "--document=change:old"], "# Old", "2026-12-01T00:00:00Z");
    // The text's read fails a moment after it started, as a command does.
    const spawn = vi.fn(async (_c: string, args: string[]) => {
      if (args.includes("--documents")) return ok(catalogueOf("change:old"));
      await new Promise((r) => setTimeout(r, 20));
      return failed;
    });
    const app = createFileRouter({
      getProjectById: () => ({ id: "p", name: "P", path: "/p", settings: { shipwrightVersion: "2.0" } }),
      swDocuments: server(spawn),
    });
    const open = (more = "") => app.request(`/api/external/projects/p/file?path=sw-document:change:old.md${more}`);
    const first = await open();
    expect(await first.text()).toBe("# Old");
    expect(first.headers.get("X-Sw-Refreshing")).toBe("1");
    await new Promise((r) => setTimeout(r, 60));
    // The viewer's own second request, and every later opening, end the same way.
    for (const more of ["&after=refresh", "", ""]) {
      const res = await open(more);
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: "broke" });
    }
  });

  it("answers from a new run, not from the old failure, once sw works again", async () => {
    await fill("change:old");
    await createSwKeptStore(dir).save("/p", ["show", "--document=change:old"], "# Old", "2026-12-01T00:00:00Z");
    let broken = true;
    const spawn = vi.fn(async (_c: string, args: string[]) => {
      if (args.includes("--documents")) return ok(catalogueOf("change:old"));
      await new Promise((r) => setTimeout(r, 10));
      return broken ? failed : ok("# Fresh");
    });
    const app = createFileRouter({
      getProjectById: () => ({ id: "p", name: "P", path: "/p", settings: { shipwrightVersion: "2.0" } }),
      swDocuments: server(spawn),
    });
    const open = () => app.request("/api/external/projects/p/file?path=sw-document:change:old.md");
    await open();
    await new Promise((r) => setTimeout(r, 40));
    broken = false; // well within the minute the failure is recorded for
    const res = await open();
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Sw-Refreshing")).toBeNull();
    expect(await res.text()).toBe("# Fresh");
  });

  it("counts nothing as kept when the only output was rejected", async () => {
    const spawn = vi.fn(async () => ok('{"schema_version": 2}'));
    const documents = server(spawn);
    await expect(documents.bundle("/p")).rejects.toThrow("expected shape");
    expect(documents.kept("/p")).toBe(false);
    await documents.read("/p", ["grade", "--json"], true);
    expect(documents.kept("/p")).toBe(false);
    expect(createSwKeptStore(dir).load("/p", ["grade", "--json"])).toBeNull();
  });

  it("removes only its own file when a document leaves the list while its text is written", async () => {
    const store = createSwKeptStore(dir);
    let written: () => void = () => {};
    let saved = false;
    const slow = {
      ...store,
      save: async (...a: Parameters<typeof store.save>) => {
        if (a[1][1] === "--document=change:old") await new Promise<void>((r) => (written = r));
        await store.save(...a);
        if (a[1][1] === "--document=change:old") saved = true;
      },
    };
    let clock = 0;
    let list = catalogueOf("change:old");
    const spawn = vi.fn(async (_c: string, args: string[]) =>
      ok(args.includes("--documents") ? list : args.includes("grade") ? '{"gradeable": false}' : "# Old"),
    );
    const documents = createSwDocuments({ spawn: spawn as never, hasEntry: () => true, now: () => clock, store: slow });
    await documents.read("/p", ["grade", "--json"]);
    await documents.text("/p", "change:old"); // its write is still on the way
    list = catalogueOf("change:new");
    clock = 61_000;
    await documents.bundle("/p");
    await new Promise((r) => setTimeout(r, 30));
    written();
    // The file is written first and removed after: both take as long as the disk takes.
    await vi.waitFor(() => {
      expect(saved).toBe(true);
      expect(store.load("/p", ["show", "--document=change:old"])).toBeNull();
    });
    expect(store.load("/p", ["grade", "--json"])).not.toBeNull();
    expect(store.load("/p", ["show", "--documents"])).not.toBeNull();
  });

  it("retries failed reads one after another, across projects", async () => {
    let clock = 0;
    const { spawn, answer } = held();
    const documents = server(spawn, () => clock);
    for (const cwd of ["/a", "/b"]) {
      await createSwKeptStore(dir).save(cwd, ["show", "--documents"], catalogueOf("change:x"), "2026-12-01T00:00:00Z");
      await documents.bundle(cwd);
      await answer(failed);
    }
    clock = 61_000;
    expect(documents.kept("/a") && documents.kept("/b")).toBe(true);
    await new Promise((r) => setImmediate(r));
    expect(spawn).toHaveBeenCalledTimes(3);
    await answer(ok(catalogueOf("change:x")));
    await new Promise((r) => setImmediate(r));
    expect(spawn).toHaveBeenCalledTimes(4);
  });

  it("drops texts and files of documents the list no longer has", async () => {
    await fill("change:old");
    const store = createSwKeptStore(dir);
    await store.save("/p", ["show", "--document=change:old"], "# Old", "2026-12-01T00:00:00Z");
    await store.save("/p", ["grade", "--json"], '{"gradeable": false}', "2026-12-01T00:00:00Z");
    const { spawn, answer } = held();
    await titles(server(spawn));
    await answer(ok(catalogueOf("change:new")));
    await vi.waitFor(() => expect(store.load("/p", ["show", "--document=change:old"])).toBeNull());
    expect(store.load("/p", ["grade", "--json"])).not.toBeNull();
  });

  it("starts no text read for a project forgotten while the list was read", async () => {
    const { spawn, answer } = held();
    const documents = server(spawn);
    const text = documents.text("/p", "change:a");
    documents.forget("/p");
    await answer(ok(catalogueOf("change:a")));
    await expect(text).resolves.toBeNull();
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(createSwKeptStore(dir).load("/p", ["show", "--documents"])).toBeNull();
  });

  it("stops priming for a project forgotten on the way", async () => {
    const { spawn, answer } = held();
    const documents = server(spawn);
    documents.prime("/p", () => true);
    await new Promise((r) => setImmediate(r));
    documents.forget("/p");
    await answer(ok(catalogueOf("audit", "matrix")));
    await new Promise((r) => setTimeout(r, 20));
    expect(spawn).toHaveBeenCalledTimes(1);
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
      documents: { kept: () => true, keptParts: () => ({ catalogue: false, grade: true }) },
    });
    const body = await (await app.request("/api/external/sw-freshness")).json();
    expect(body).toEqual({ status: ["a"], documents: ["a"], catalogue: [], grade: ["a"] });
  });
});
