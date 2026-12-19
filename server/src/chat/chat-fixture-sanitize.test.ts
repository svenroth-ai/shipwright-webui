/*
 * chat-fixture-sanitize.test.ts — the machine-data scan is not vacuous and the
 * sanitizer removes what it must (FR-01.86, E-19).
 */
import { describe, expect, it } from "vitest";

import { createSanitizer, machineDataIn } from "./chat-fixture-sanitize.js";

describe("machineDataIn", () => {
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
