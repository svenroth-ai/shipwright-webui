/*
 * leadwright-state-reader.test.ts — the one server reader for
 * `<leadsRoot>/leadwright.json` (assistant-sessions WU B1): presence,
 * schema validation against the vendored Leadwright schema, the mtime
 * cache, and every named failure. Temp leadsRoots only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { OPEN_RETRY_DELAYS_MS, readLeadwrightState, resetLeadwrightStateCache } from "./leadwright-state-reader.js";
import { findUnsupportedKeywords } from "./json-schema-subset.js";
import { leadwrightStateDoc, makeAssistant, writeAssistants, writeLeadwrightState } from "../test/leadwright-state-fixture.js";
import { VENDORED_SCHEMA, leadsRoot, LATER } from "./leadwright-state-reader.fixtures.js";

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
  it("reads a watcher with historical Claude and Codex grants and still rejects an invalid proof", () => {
    const at = "2026-12-01T12:00:00.000Z";
    const session = "12345678-1234-4123-8123-123456789abc";
    const project = path.join(leadsRoot, "project");
    const history = { window: { from: at, mode: "now", confirmedAt: at, throughByte: 256 },
      identity: "1:2:3", prefix: { bytes: 256, digest: "a".repeat(64) }, alias: "Synthetic handoff" };
    const makeWatcher = (digest: string) => makeAssistant("watcher", { stage: "watches", observationSources: {
      claude: { mode: "sessions", sessions: [{ sessionId: session, project, history }] },
      codex: { mode: "sessions", sessions: [{ threadId: session, project,
        rollout: "sessions/2026/12/01/rollout-2026-12-01T12-00-00-" + session + ".jsonl",
        history: { ...history, prefix: { ...history.prefix, digest } } }] },
    } });
    writeAssistants(leadsRoot, { watcher: makeWatcher(history.prefix.digest) });
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: true });
    resetLeadwrightStateCache();
    writeAssistants(leadsRoot, { watcher: makeWatcher("invalid") });
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: false, reason: "invalid" });
  });

  // @covers FR-01.71
  it("accepts an archived assistant (its own oneOf arm)", () => {
    writeAssistants(leadsRoot, {
      old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
    });
    expect(readLeadwrightState(leadsRoot).ok).toBe(true);
  });

  // @covers FR-01.71
  it("an older state file whose assistant still carries allowed_tools reads as before (Leadwright dropped the field)", () => {
    writeAssistants(leadsRoot, {
      planner: makeAssistant("planner", { allowed_tools: ["Read", "Grep"] }),
      writer: makeAssistant("writer", { allowed_tools: [] }),
    });
    const result = readLeadwrightState(leadsRoot);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.state.assistants ?? {})).toEqual(["planner", "writer"]);
    expect(result.state.assistants?.planner).not.toHaveProperty("allowed_tools");
  });

  // @covers FR-01.71
  it("the vendored schema no longer lists allowed_tools; if a re-vendor brings it back, drop the reader's shim on purpose", () => {
    expect(readFileSync(VENDORED_SCHEMA, "utf8")).not.toContain('"allowed_tools"');
  });

  // @covers FR-01.71
  it("an unknown assistant field other than allowed_tools is still refused (the schema stays closed)", () => {
    writeAssistants(leadsRoot, { planner: makeAssistant("planner", { invented_field: 1 }) });
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: false, reason: "invalid" });
  });

  // @covers FR-01.71
  it("an assistant stored under the key __proto__ still reaches validation and is refused (the key pattern refuses it)", () => {
    const doc = `{"schemaVersion":1,"assistants":{"planner":${JSON.stringify(makeAssistant("planner"))},"__proto__":${JSON.stringify(makeAssistant("x"))}}}`;
    writeLeadwrightState(leadsRoot, doc);
    expect(readLeadwrightState(leadsRoot)).toMatchObject({ ok: false, reason: "invalid" });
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
