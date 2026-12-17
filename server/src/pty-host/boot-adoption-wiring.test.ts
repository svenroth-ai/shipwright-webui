/*
 * Boot adoption asks "does a task own this key?" with the SAME store the terminal routes resolve tasks from.
 * (External review of the previous iterate flagged this predicate; it was verified by reading and is pinned here:
 * a key with no task is killed at boot, a key with a task is adopted, and both sides use one store.)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const index = readFileSync(path.join(here, "../index.ts"), "utf8");

// @covers FR-01.28
describe("index.ts boot adoption wiring", () => {
  it("the task-existence predicate reads sdkSessionsStore", () => {
    expect(index).toMatch(/adoptSessions\(ptyManager, \(key\) => sdkSessionsStore\.get\(key\) !== undefined\)/);
  });

  it("the terminal routes resolve tasks from that same store", () => {
    const m = /createTerminalRoutes\(\{[^}]*?store: sdkSessionsStore/s.exec(index);
    expect(m).not.toBeNull();
  });

  it("the stranded preflight is wired to the manager before the first request", () => {
    expect(index.indexOf("setSpawnPreflight")).toBeGreaterThan(0);
    expect(index.indexOf("setSpawnPreflight")).toBeLessThan(index.indexOf("const server = serve("));
  });
});
