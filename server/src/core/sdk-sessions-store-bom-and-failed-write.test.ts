/*
 * sdk-sessions-store-bom-and-failed-write.test.ts — two store fixes carried from
 * the assistant-sessions WU 4A2 reviews (WU 4A3):
 *   - a task list that starts with a UTF-8 byte order mark (hand-edited with
 *     Windows PowerShell 5) used to load as zero rows, and the next save emptied
 *     it;
 *   - a failed write left the OLD merge baseline behind, so another row's
 *     foreign change read as ours on the next persist and could write an older
 *     value over a newer one.
 * Real file system and real lock, in a throwaway folder; never the real home.
 */
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as lockfile from "proper-lockfile";
import { afterEach, describe, expect, it } from "vitest";

import { SdkSessionsStore, type ExternalTask, type SdkSessionsFile, type SdkSessionsStoreDeps } from "./sdk-sessions-store.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tmpFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdk-sessions-bom-"));
  dirs.push(dir);
  return path.join(dir, "sdk-sessions.json");
}

function realDeps(overrides: Partial<SdkSessionsStoreDeps> = {}): SdkSessionsStoreDeps {
  return {
    readFile: (p, e) => fsp.readFile(p, e as BufferEncoding),
    writeFile: (p, d) => fsp.writeFile(p, d),
    existsSync: (p) => fs.existsSync(p),
    mkdirSync: (p, o) => {
      fs.mkdirSync(p, o);
    },
    ensureFile: (p) => {
      if (!fs.existsSync(p)) fs.writeFileSync(p, "");
    },
    lock: async (p) => lockfile.lock(p, { retries: { retries: 5, minTimeout: 20 } }),
    rename: (from, to) => fsp.rename(from, to),
    ...overrides,
  };
}

function row(taskId: string, over: Partial<ExternalTask> = {}): ExternalTask {
  return {
    taskId,
    sessionUuid: `uuid-${taskId}`,
    cwd: "/tmp/proj",
    pluginDirs: [],
    state: "active",
    title: `title-${taskId}`,
    projectId: "proj-1",
    createdAt: "2026-07-10T00:00:00.000Z",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    ...over,
  };
}

const body = (sessions: Record<string, ExternalTask>) => JSON.stringify({ schemaVersion: 4, sessions } satisfies SdkSessionsFile, null, 2);
const BOM = String.fromCharCode(0xfeff);
const readDisk =(file: string) => JSON.parse(fs.readFileSync(file, "utf-8")) as SdkSessionsFile;

describe("a task list with a byte order mark", () => {
  // @covers FR-01.10
  it("loads its rows and the next save keeps them", async () => {
    const file = tmpFile();
    fs.writeFileSync(file, `${BOM}${body({ A: row("A") })}`);
    expect(fs.readFileSync(file)[0]).toBe(0xef);
    const store = new SdkSessionsStore(file, realDeps());
    await store.load();
    expect(store.get("A")?.title).toBe("title-A");
    store.patch("A", { title: "patched" });
    await store.persist();
    const after = readDisk(file);
    expect(after.sessions.A.title).toBe("patched");
    expect(Object.keys(after.sessions)).toEqual(["A"]);
  }, 15_000);

  // @covers FR-01.10
  it("a save that finds a BOM-prefixed file on disk (written by hand after the load) keeps the foreign rows", async () => {
    const file = tmpFile();
    fs.writeFileSync(file, body({ A: row("A") }));
    const store = new SdkSessionsStore(file, realDeps());
    await store.load();
    fs.writeFileSync(file, `${BOM}${body({ A: row("A"), B: row("B") })}`);
    store.patch("A", { title: "mine" });
    await store.persist();
    const after = readDisk(file).sessions;
    expect(after.A.title).toBe("mine");
    expect(after.B).toBeDefined();
  }, 15_000);

  // @covers FR-01.10
  it("an unreadable file with content is set aside before the save rewrites it", async () => {
    const file = tmpFile();
    fs.writeFileSync(file, body({ A: row("A") }));
    const store = new SdkSessionsStore(file, realDeps());
    await store.load();
    fs.writeFileSync(file, "{ not : json ]");
    store.patch("A", { title: "mine" });
    await store.persist();
    const aside = fs.readdirSync(path.dirname(file)).filter((f) => f.includes(".corrupt-"));
    expect(aside).toHaveLength(1);
    expect(fs.readFileSync(path.join(path.dirname(file), aside[0]), "utf-8")).toBe("{ not : json ]");
    expect(readDisk(file).sessions.A.title).toBe("mine");
  }, 15_000);

  // @covers FR-01.10
  it("refuses to rewrite an unreadable file whose content cannot be set aside", async () => {
    const file = tmpFile();
    fs.writeFileSync(file, body({ A: row("A") }));
    const store = new SdkSessionsStore(file, realDeps({
      writeFile: async (p, d) => {
        if (String(p).includes(".corrupt-")) throw new Error("EACCES");
        await fsp.writeFile(p, d);
      },
    }));
    await store.load();
    fs.writeFileSync(file, "{ not : json ]");
    store.patch("A", { title: "mine" });
    await expect(store.persist()).rejects.toThrow("EACCES");
    expect(fs.readFileSync(file, "utf-8")).toBe("{ not : json ]");
    expect(fs.readdirSync(path.dirname(file)).filter((f) => f.includes(".tmp-") || f.includes(".corrupt-"))).toEqual([]);
  }, 15_000);
});

describe("a task list with content that reads as no rows at all", () => {
  // @covers FR-01.10
  it("is refused, not rewritten: the save fails and the file keeps its bytes", async () => {
    const file = tmpFile();
    fs.writeFileSync(file, body({ A: row("A") }));
    const store = new SdkSessionsStore(file, realDeps());
    await store.load();
    // Two rows a future or hand-edited file holds that this build cannot validate.
    const unreadable = JSON.stringify({ schemaVersion: 4, sessions: { A: { nonsense: true }, B: 7 } }, null, 2);
    fs.writeFileSync(file, unreadable);
    store.patch("A", { title: "mine" });
    await expect(store.persist()).rejects.toThrow("none could be read");
    expect(fs.readFileSync(file, "utf-8")).toBe(unreadable);
  }, 15_000);

  // @covers FR-01.10
  it("an empty sessions object is a legitimately empty list and is saved", async () => {
    const file = tmpFile();
    fs.writeFileSync(file, body({}));
    const store = new SdkSessionsStore(file, realDeps());
    await store.load();
    const created = store.create({ title: "new", cwd: "/tmp/proj" });
    await store.persist();
    expect(Object.keys(readDisk(file).sessions)).toEqual([created.taskId]);
  }, 15_000);
});

describe("a task list in UTF-16 (PowerShell 5 default)", () => {
  // @covers FR-01.10
  it("is refused, not overwritten, because it cannot be set aside byte-exact", async () => {
    const file = tmpFile();
    fs.writeFileSync(file, body({ A: row("A") }));
    const store = new SdkSessionsStore(file, realDeps());
    await store.load();
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(body({ A: row("A", { title: "Käse" }) }), "utf16le")]);
    fs.writeFileSync(file, utf16);
    store.patch("A", { title: "mine" });
    await expect(store.persist()).rejects.toThrow("not valid UTF-8");
    expect(fs.readFileSync(file).equals(utf16)).toBe(true);
  }, 15_000);
});

describe("a failed write", () => {
  // @covers FR-01.10
  it("does not let another row's foreign change read as ours on the next persist", async () => {
    const file = tmpFile();
    fs.writeFileSync(file, body({ A: row("A"), B: row("B", { claimedBy: "old" }) }));
    let failNext = false;
    const store = new SdkSessionsStore(file, realDeps({
      rename: async (from, to) => {
        if (failNext) {
          failNext = false;
          throw Object.assign(new Error("EIO"), { code: "EIO" });
        }
        await fsp.rename(from, to);
      },
    }));
    await store.load();

    // Another server changes row B; this server changes row A and its write fails.
    const first = readDisk(file);
    first.sessions.B = { ...first.sessions.B, claimedBy: "newer" };
    fs.writeFileSync(file, JSON.stringify(first, null, 2));
    store.patch("A", { title: "mine" });
    failNext = true;
    await expect(store.persist()).rejects.toThrow("EIO");

    // The other server moves B on again; our retry must keep ITS value, not the older one we merged in.
    const second = readDisk(file);
    second.sessions.B = { ...second.sessions.B, claimedBy: "newest" };
    fs.writeFileSync(file, JSON.stringify(second, null, 2));
    await store.persist();

    const after = readDisk(file).sessions;
    expect(after.A.title).toBe("mine");
    expect(after.B.claimedBy).toBe("newest");
  }, 15_000);

  // @covers FR-01.10
  it("a compare-and-set that refuses leaves the baseline in step with disk too", async () => {
    const file = tmpFile();
    fs.writeFileSync(file, body({ A: row("A"), B: row("B", { claimedBy: "old" }) }));
    const store = new SdkSessionsStore(file, realDeps());
    await store.load();
    const first = readDisk(file);
    first.sessions.B = { ...first.sessions.B, claimedBy: "newer" };
    fs.writeFileSync(file, JSON.stringify(first, null, 2));
    store.patch("A", { title: "mine" });
    await expect(store.persist(() => { throw new Error("refused"); })).rejects.toThrow("refused");
    const second = readDisk(file);
    second.sessions.B = { ...second.sessions.B, claimedBy: "newest" };
    fs.writeFileSync(file, JSON.stringify(second, null, 2));
    await store.persist();
    expect(readDisk(file).sessions.B.claimedBy).toBe("newest");
  }, 15_000);
});
