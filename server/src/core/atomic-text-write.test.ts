import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { writeTextAtomic } from "./atomic-text-write.js";

describe("writeTextAtomic (R-19c)", () => {
  // @covers FR-01.86
  it("a reader during a slow write sees the old content, then the new; no temp file is left", async () => {
    const dir = await mkdtemp(join(tmpdir(), "atomic-"));
    const target = join(dir, "settings.json");
    await writeFile(target, "OLD");
    let seen = "";
    const slow = {
      writeFile: async (p: string, d: string) => { await writeFile(p, d.slice(0, 1)); seen = await readFile(target, "utf-8"); await writeFile(p, d); },
      rename: (await import("node:fs/promises")).rename,
      unlink: (await import("node:fs/promises")).unlink,
    };
    await writeTextAtomic(target, "NEW-CONTENT", slow);
    expect(seen).toBe("OLD");
    expect(await readFile(target, "utf-8")).toBe("NEW-CONTENT");
    expect(await readdir(dir)).toEqual(["settings.json"]);
  });

  // @covers FR-01.86
  it("a failed write keeps the old content and removes the temp file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "atomic-"));
    const target = join(dir, "settings.json");
    await writeFile(target, "OLD");
    const fs = await import("node:fs/promises");
    const failing = { writeFile: async (p: string, d: string) => { await writeFile(p, d.slice(0, 2)); throw new Error("disk full"); }, rename: fs.rename, unlink: fs.unlink };
    await expect(writeTextAtomic(target, "NEW-CONTENT", failing)).rejects.toThrow("disk full");
    expect(await readFile(target, "utf-8")).toBe("OLD");
    expect(await readdir(dir)).toEqual(["settings.json"]);
  });
});
