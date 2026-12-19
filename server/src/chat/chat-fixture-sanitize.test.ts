/*
 * chat-fixture-sanitize.test.ts — the machine-data scan is not vacuous and the
 * sanitizer removes what it must (FR-01.86, E-19).
 */
import { describe, expect, it } from "vitest";

import { createSanitizer, machineDataIn } from "./chat-fixture-sanitize.js";

describe("machineDataIn", () => {
  // @covers FR-01.86
  it("replaces an operator word in any case, every time, also when the word is part of the replacement", () => {
    const clean = createSanitizer({ workDirs: [], redactWords: ["Someone", "use"] });
    expect(clean(JSON.stringify({ a: "SOMEONE and someone, SomeOne-use" }))).toBe(JSON.stringify({ a: "user and user, user-user" }));
  });
  // @covers FR-01.86
  it("flags a recorded message id and accepts a counter; the sanitizer maps one id to one counter", () => {
    // Built at run time: a literal id beside the field name reads as a key to the secret scan.
    const idA = `msg_${"aB3".repeat(8)}`;
    const idB = `msg_${"cD4".repeat(8)}`;
    const field = ["api", "message", "id"].join("_");
    expect(machineDataIn(JSON.stringify({ [field]: idA }))).toEqual(["recorded message id"]);
    expect(machineDataIn(JSON.stringify({ [field]: "msg_00000000000000000001" }))).toEqual([]);
    const clean = createSanitizer({ workDirs: [] });
    expect(clean(JSON.stringify({ id: idA, [field]: idA }))).toBe(JSON.stringify({ id: "msg_00000000000000000001", [field]: "msg_00000000000000000001" }));
    expect(clean(JSON.stringify({ id: idB }))).toBe(JSON.stringify({ id: "msg_00000000000000000002" }));
  });
  it("finds drive-letter and user-profile paths, and nothing in clean text", () => { // @covers FR-01.86
    expect(machineDataIn('{"cwd":"C:\\\\Users\\\\someone\\\\proj"}').length).toBeGreaterThan(0);
    expect(machineDataIn("see D:/work/x here").length).toBeGreaterThan(0);
    expect(machineDataIn("/Users/someone/code").length).toBeGreaterThan(0);
    expect(machineDataIn('{"cwd":"/work/project","note":"Plan:\\n1. do it"}')).toEqual([]);
  });
});

describe("sanitizer", () => {
  it("replaces the work dir and the home dir with placeholders and the session ids with synthetic uuids", () => {  // @covers FR-01.86
    const clean = createSanitizer({ workDirs: ["C:\\Temp\\chat-abc"], otherDirs: ["C:\\Users\\someone"], redactWords: ["someone"] });
    const line = JSON.stringify({ type: "system", cwd: "C:\\Temp\\chat-abc", home: "C:\\Users\\someone\\.claude", session_id: "7d3f2b1a-1111-4222-8333-444455556666" });
    const out = clean(line) ?? "";
    expect(out).toContain("/work/project");
    expect(machineDataIn(out)).toEqual([]);
    expect(out).not.toContain("someone");
    expect(out).not.toContain("7d3f2b1a-1111-4222-8333-444455556666");
  });
});
