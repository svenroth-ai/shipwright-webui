/*
 * leadwright-state-reader.test.ts — the one server reader for
 * `<leadsRoot>/leadwright.json` (assistant-sessions WU B1): presence,
 * schema validation against the vendored Leadwright schema, the mtime
 * cache, and every named failure. Temp leadsRoots only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { OPEN_RETRY_DELAYS_MS, RACY_WINDOW_MS, readLeadwrightState, resetLeadwrightStateCache } from "./leadwright-state-reader.js";
import { findUnsupportedKeywords } from "./json-schema-subset.js";
import { leadwrightStateDoc, makeAssistant, writeAssistants, writeLeadwrightState } from "../test/leadwright-state-fixture.js";

const VENDORED_SCHEMA = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "vendor",
  "leadwright",
  "leadwright-state.schema.json",
);

let leadsRoot: string;

/** A clock safely past the racy window, so a freshly written file is cacheable. */
const LATER = () => Date.now() + RACY_WINDOW_MS + 60_000;

beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "lw-state-reader-"));
  resetLeadwrightStateCache();
});

afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

describe("readLeadwrightState — presence and success", () => {
  // @covers FR-01.71
  it("a missing leadwright.json is `absent` (Leadwright not set up)", () => {
    expect(readLeadwrightState(leadsRoot)).toEqual({ ok: false, reason: "absent" });
  });

  // @covers FR-01.71
  it("returns both assistants of a schema-valid file, with stage and status", () => {
    writeAssistants(leadsRoot, {
      planner: makeAssistant("planner", { stage: "proposes" }),
      writer: makeAssistant("writer", { reports_to: "planner", status: "inactive", wake: { event: { type: "task_done" } } }),
    });
    const result = readLeadwrightState(leadsRoot);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.state.assistants ?? {})).toEqual(["planner", "writer"]);
    expect(result.state.assistants?.planner.stage).toBe("proposes");
    expect(result.state.assistants?.writer.status).toBe("inactive");
  });

  // @covers FR-01.71
  it("accepts an archived assistant (its own oneOf arm)", () => {
    writeAssistants(leadsRoot, {
      old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
    });
    expect(readLeadwrightState(leadsRoot).ok).toBe(true);
  });

  // @covers FR-01.71
  it("CRLF line endings still read; a UTF-8 BOM is `invalid` (machine-written format)", () => {
    const doc = JSON.stringify({ schemaVersion: 1, assistants: { planner: makeAssistant("planner") } }, null, 2);
    writeFileSync(path.join(leadsRoot, "leadwright.json"), doc.replace(/\n/g, "\r\n"), "utf8");
    const result = readLeadwrightState(leadsRoot);
    expect(result.ok && Object.keys(result.state.assistants ?? {})).toEqual(["planner"]);
    resetLeadwrightStateCache();
    writeFileSync(path.join(leadsRoot, "leadwright.json"), "\uFEFF" + doc, "utf8");
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: false, reason: "invalid" });
  });

  // @covers FR-01.71
  it("a JSON parse failure names only the position, never file content", () => {
    writeFileSync(path.join(leadsRoot, "leadwright.json"), '{"schemaVersion":1,"assistants":{"secret-body-text', "utf8");
    const result = readLeadwrightState(leadsRoot);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(JSON.stringify(result)).not.toContain("secret-body-text");
  });
});

describe("readLeadwrightState — mtime cache", () => {
  // @covers FR-01.71
  it("an unchanged file is not re-parsed on the second read (spy-verified)", () => {
    writeAssistants(leadsRoot, { planner: makeAssistant("planner") });
    const parse = vi.fn((raw: string) => JSON.parse(raw) as unknown);
    const first = readLeadwrightState(leadsRoot, { parse, nowMs: LATER });
    const second = readLeadwrightState(leadsRoot, { parse, nowMs: LATER });
    expect(parse).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  // @covers FR-01.71
  it("a racily-clean file (modified inside the racy window) is re-parsed every time, never served from the cache (WU B2)", () => {
    writeAssistants(leadsRoot, { planner: makeAssistant("planner") });
    const parse = vi.fn((raw: string) => JSON.parse(raw) as unknown);
    readLeadwrightState(leadsRoot, { parse, nowMs: () => Date.now() });
    readLeadwrightState(leadsRoot, { parse, nowMs: () => Date.now() });
    expect(parse).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.71
  it("a changed file is re-read, and the next read returns the new data", () => {
    writeAssistants(leadsRoot, { planner: makeAssistant("planner") });
    const parse = vi.fn((raw: string) => JSON.parse(raw) as unknown);
    readLeadwrightState(leadsRoot, { parse });
    writeAssistants(leadsRoot, { planner: makeAssistant("planner"), writer: makeAssistant("writer") });
    const result = readLeadwrightState(leadsRoot, { parse });
    expect(parse).toHaveBeenCalledTimes(2);
    expect(result.ok && Object.keys(result.state.assistants ?? {})).toEqual(["planner", "writer"]);
  });

  // @covers FR-01.71
  it("a file that disappears reads as absent again, not as the cached state", () => {
    writeAssistants(leadsRoot, { planner: makeAssistant("planner") });
    expect(readLeadwrightState(leadsRoot).ok).toBe(true);
    rmSync(path.join(leadsRoot, "leadwright.json"));
    expect(readLeadwrightState(leadsRoot)).toEqual({ ok: false, reason: "absent" });
  });

  // @covers FR-01.71
  it("a broken file is cached too: not re-parsed while it stays unchanged", () => {
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ planner: makeAssistant("planner", { stage: "boss" as never }) }));
    const parse = vi.fn((raw: string) => JSON.parse(raw) as unknown);
    readLeadwrightState(leadsRoot, { parse, nowMs: LATER });
    readLeadwrightState(leadsRoot, { parse, nowMs: LATER });
    expect(parse).toHaveBeenCalledTimes(1);
  });
});

describe("readLeadwrightState — Windows replace window (WU B2)", () => {
  function failingOpen(code: string, failures: number): typeof openSync {
    let left = failures;
    return ((...args: Parameters<typeof openSync>) => {
      if (left > 0) {
        left--;
        throw Object.assign(new Error(`${code}: operation not permitted, open '${leadsRoot}'`), { code });
      }
      return openSync(...args);
    }) as typeof openSync;
  }

  // @covers FR-01.71
  it.each(["EPERM", "EBUSY", "EACCES"])("an open that fails with %s while Leadwright renames the file is retried and then reads", (code) => {
    writeAssistants(leadsRoot, { planner: makeAssistant("planner") });
    const sleep = vi.fn();
    const result = readLeadwrightState(leadsRoot, { openSync: failingOpen(code, 2), sleep });
    expect(result.ok).toBe(true);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual(OPEN_RETRY_DELAYS_MS.slice(0, 2));
  });

  // @covers FR-01.71
  it("gives up after the bounded retries: read_failed names the code only, never the absolute path", () => {
    writeAssistants(leadsRoot, { planner: makeAssistant("planner") });
    const sleep = vi.fn();
    const result = readLeadwrightState(leadsRoot, { openSync: failingOpen("EBUSY", 99), sleep });
    expect(result).toEqual({ ok: false, reason: "read_failed", detail: "EBUSY" });
    expect(sleep).toHaveBeenCalledTimes(OPEN_RETRY_DELAYS_MS.length);
    expect(OPEN_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(200);
  });

  // @covers FR-01.71
  it("a non-transient open error is not retried", () => {
    const sleep = vi.fn();
    const result = readLeadwrightState(leadsRoot, { openSync: failingOpen("EIO", 1), sleep, noFollowFlag: 0x20000 });
    expect(result).toEqual({ ok: false, reason: "read_failed", detail: "EIO" });
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe("readLeadwrightState — fails closed with a named error", () => {
  // @covers FR-01.71
  it("a schema mismatch is `invalid`, naming the JSON path", () => {
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ planner: makeAssistant("planner", { stage: "boss" as never }) }));
    const result = readLeadwrightState(leadsRoot);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(!result.ok && "detail" in result && result.detail).toMatch(/^\/assistants\/planner\/stage: expected one of/);
  });

  // @covers FR-01.71
  it("only the consumed slice is validated: a new top-level key or a changed subtree this repo never reads still reads", () => {
    writeLeadwrightState(leadsRoot, {
      schemaVersion: 1,
      assistants: { planner: makeAssistant("planner") },
      runtime: { someNewCounter: 3 },
      futureTopLevel: true,
    });
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: true });
  });

  // @covers FR-01.71
  it("keeps only the consumed slice: messages, runtime and other subtrees are not held or handed out (WU B2)", () => {
    writeLeadwrightState(leadsRoot, {
      schemaVersion: 1,
      assistants: { planner: makeAssistant("planner") },
      messages: { m1: { text: "a private message body" } },
      runtime: { someNewCounter: 3 },
    });
    const result = readLeadwrightState(leadsRoot);
    if (!result.ok) throw new Error("expected ok");
    expect(Object.keys(result.state).sort()).toEqual(["assistants", "schemaVersion"]);
  });

  // @covers FR-01.71
  it("an unknown field inside an assistant record is still `invalid` (the consumed slice stays closed)", () => {
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ planner: { ...makeAssistant("planner"), extra: 1 } as never }));
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: false, reason: "invalid" });
  });

  // @covers FR-01.71
  it("a missing schemaVersion is `invalid`, never read as a valid store", () => {
    writeLeadwrightState(leadsRoot, { assistants: {} });
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: false, reason: "invalid" });
  });

  // @covers FR-01.71
  it("an assistant id named `you` is `invalid` (reserved for the operator)", () => {
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ you: makeAssistant("you") }));
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: false, reason: "invalid" });
  });

  // @covers FR-01.71
  it("a newer schemaVersion is refused by name, not as a vague mismatch", () => {
    writeLeadwrightState(leadsRoot, { schemaVersion: 2, assistants: {} });
    expect(readLeadwrightState(leadsRoot)).toEqual({
      ok: false,
      reason: "unsupported_version",
      detail: "schemaVersion 2 is newer than the supported 1",
    });
  });

  // @covers FR-01.71
  it("a zero-length file is `empty` — a lost write, never an empty store", () => {
    writeFileSync(path.join(leadsRoot, "leadwright.json"), "");
    expect(readLeadwrightState(leadsRoot)).toEqual({ ok: false, reason: "empty" });
  });

  // @covers FR-01.71
  it("non-JSON content is `invalid`", () => {
    writeLeadwrightState(leadsRoot, "{ not json");
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: false, reason: "invalid" });
  });

  // @covers FR-01.71
  it("a symlinked final component (ELOOP from the O_NOFOLLOW open) is `symlink`", () => {
    const eloop = (() => {
      throw Object.assign(new Error("ELOOP"), { code: "ELOOP" });
    }) as unknown as typeof import("node:fs").openSync;
    expect(readLeadwrightState(leadsRoot, { openSync: eloop, noFollowFlag: 0x20000 })).toEqual({
      ok: false,
      reason: "symlink",
    });
  });

  // @covers FR-01.71
  it("without O_NOFOLLOW (Windows) a symlinked file is refused by the lstat fallback, before any open", () => {
    writeAssistants(leadsRoot, { a: makeAssistant("a") });
    const neverOpen = (() => {
      throw new Error("must not open a symlink");
    }) as unknown as typeof import("node:fs").openSync;
    const result = readLeadwrightState(leadsRoot, {
      noFollowFlag: undefined,
      lstatSync: () => ({ isSymbolicLink: () => true }),
      openSync: neverOpen,
    });
    expect(result).toEqual({ ok: false, reason: "symlink" });
  });

  // @covers FR-01.71
  it("without O_NOFOLLOW a regular file still reads, and a missing one is still `absent`", () => {
    expect(readLeadwrightState(leadsRoot, { noFollowFlag: undefined })).toEqual({ ok: false, reason: "absent" });
    writeAssistants(leadsRoot, { a: makeAssistant("a") });
    expect(readLeadwrightState(leadsRoot, { noFollowFlag: undefined })).toMatchObject({ ok: true });
  });

  // @covers FR-01.71
  it("any other open error is `read_failed`, never `absent`", () => {
    const eacces = (() => {
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    }) as unknown as typeof import("node:fs").openSync;
    expect(readLeadwrightState(leadsRoot, { openSync: eacces, noFollowFlag: 0x20000, sleep: () => {} })).toMatchObject({
      ok: false,
      reason: "read_failed",
    });
  });

  // @covers FR-01.71
  it("a path that opens but is not a regular file is refused as `invalid` after fstat", () => {
    // A directory opens read-only (POSIX and Windows) and reaches the fstat
    // check; a FIFO or a device takes the same `isFile()` branch.
    mkdirSync(path.join(leadsRoot, "leadwright.json"));
    expect(readLeadwrightState(leadsRoot)).toEqual({ ok: false, reason: "invalid", detail: "/: not a regular file" });
  });
});

describe("vendored leadwright-state.schema.json — the validator covers it", () => {
  // @covers FR-01.71
  it("uses no keyword the subset validator does not implement", () => {
    const schema = JSON.parse(readFileSync(VENDORED_SCHEMA, "utf8")) as unknown;
    expect(findUnsupportedKeywords(schema)).toEqual([]);
  });

  // Content pin for the consumed slice: runs in CI even when the real-checkout
  // drift check skips, so a re-vendor that changes what this reader depends
  // on goes red here (external code review).
  // @covers FR-01.71
  it("pins the consumed slice: schemaVersion 1, the id pattern, the two assistant arms and the fields the views read", () => {
    const schema = JSON.parse(readFileSync(VENDORED_SCHEMA, "utf8")) as {
      required: string[];
      properties: { schemaVersion: unknown; assistants: { patternProperties: Record<string, unknown> } };
      $defs: { Assistant: { oneOf: Array<{ required: string[]; properties: Record<string, { const?: unknown; enum?: unknown }> }> } };
    };
    expect(schema.required).toEqual(["schemaVersion"]);
    expect(schema.properties.schemaVersion).toEqual({ const: 1 });
    expect(Object.keys(schema.properties.assistants.patternProperties)).toEqual(["^(?!you$)[a-z0-9][a-z0-9-]*$"]);
    const arms = schema.$defs.Assistant.oneOf;
    expect(arms).toHaveLength(2);
    for (const arm of arms) {
      expect(arm.required).toEqual(expect.arrayContaining(["name", "skill", "reports_to", "wake", "output", "status"]));
      expect(Object.keys(arm.properties)).toEqual(expect.arrayContaining(["stage"]));
    }
    expect(arms.map((arm) => arm.properties.status.const ?? arm.properties.status.enum)).toEqual(
      expect.arrayContaining([["active", "inactive"], "archived"]),
    );
  });
});

describe("cached state is shared, so it is frozen", () => {
  let root: string;
  beforeEach(() => {
    resetLeadwrightStateCache();
    root = mkdtempSync(path.join(tmpdir(), "lw-state-frozen-"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  // @covers FR-01.71
  it("a caller cannot mutate the state every later reader receives", () => {
    writeAssistants(root, { planner: makeAssistant("planner") });
    const result = readLeadwrightState(root);
    if (!result.ok) throw new Error("expected ok");
    expect(Object.isFrozen(result.state)).toBe(true);
    expect(Object.isFrozen(result.state.assistants!.planner)).toBe(true);
    expect(() => {
      (result.state.assistants!.planner as { name: string }).name = "hijacked";
    }).toThrow();
  });
});
