/*
 * leadwright-state-reader.failclosed.test.ts - failclosed cases of leadwright-state-reader.test (split out to keep each file under 300 lines; pure move).
 */
import { describe, expect, it } from "vitest";
import { mkdirSync, openSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readLeadwrightState } from "./leadwright-state-reader.js";
import { leadwrightStateDoc, makeAssistant, writeAssistants, writeLeadwrightState } from "../test/leadwright-state-fixture.js";
import { leadsRoot } from "./leadwright-state-reader.fixtures.js";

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
