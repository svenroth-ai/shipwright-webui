import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { swCleanText, swLastRunFailure, swReportedReason } from "./sw-last-run.js";

const root = mkdtempSync(path.join(tmpdir(), "sw-last-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let cases = 0;
const runs = (exit: unknown, log: string) => {
  const dir = path.join(root, String(++cases));
  const folder = path.join(dir, "2026-01-01T10-00-00-000Z");
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "output.log"), log);
  if (exit) writeFileSync(path.join(folder, "exit.json"), JSON.stringify(exit));
  return dir;
};
const later = Date.parse("2030-01-01T00:00:00Z");

describe("what is said about the last run", () => {
  // @covers FR-01.01
  it("takes only the reason of sw's report, without control characters, else the exit code", () => {
    expect(swReportedReason('{"step":"plan"}\n{"step":"stop","reason":"R"}\n')).toBe("R");
    expect(swReportedReason("Traceback\nValueError: secret\n")).toBeNull();
    expect(swReportedReason('{"level":"error","reason":"from the client"}\n')).toBeNull();
    const long = runs({ code: 2 }, `first\n${JSON.stringify({ step: "stop", reason: "y".repeat(40_000) })}\n`);
    expect(swLastRunFailure(long, [], later)).toBe(`The last run stopped: ${"y".repeat(500)}`);
    expect(swCleanText("\u001b[31mred\u001b[0m\u0007 a\u202eb\u001b]0;title\u0007")).toBe("red  a b");
    expect(swCleanText("x".repeat(900))).toHaveLength(500);
    expect(swLastRunFailure(runs({ code: 1 }, "Traceback\n"), [], later)).toBe("The last run stopped: The run ended with exit code 1.");
  });

  // @covers FR-01.01
  it("says a run without exit.json ended without a result, once it is old enough", () => {
    const dir = runs(null, "working\n");
    expect(swLastRunFailure(dir, [], Date.parse("2026-01-01T10:00:05Z"))).toBeNull();
    expect(swLastRunFailure(dir, [], later)).toBe("The last run ended without a result.");
    expect(swLastRunFailure(dir, ["2031-01-01T00:00:00Z"], later)).toBeNull();
  });
});
