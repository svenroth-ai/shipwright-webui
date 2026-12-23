/*
 * session-holder.test.ts — is a Claude process running on this session id? (FR-01.86: the reconnect at start never resumes a held session.)
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { liveSessionPid } from "./remote-control.js";

const ID = "11111111-2222-4333-8444-555555555555";
function dir(files: Record<string, string>): string {
  const d = mkdtempSync(path.join(os.tmpdir(), "sessions-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(d, name), text);
  return d;
}

describe("liveSessionPid", () => {
  it("answers the pid of a live process holding the session, with or without Remote Control", async () => { // @covers FR-01.86
    const d = dir({ "41.json": JSON.stringify({ pid: 41, sessionId: ID.toUpperCase() }) });
    expect(await liveSessionPid(ID, { sessionsDir: d, isPidAlive: () => true })).toBe(41);
  });

  it("skips a registration the caller calls stale, handing it the file's own process start", async () => { // @covers FR-01.86
    const d = dir({ "41.json": JSON.stringify({ pid: 41, sessionId: ID, procStart: "900" }) });
    const seen: unknown[] = [];
    const isStale = async (pid: number, procStart: string | null) => { seen.push([pid, procStart]); return true; };
    expect(await liveSessionPid(ID, { sessionsDir: d, isPidAlive: () => true, isStale })).toBeNull();
    expect(seen).toEqual([[41, "900"]]);
  });

  it("answers null for a stale file, another session, odd files and a missing folder", async () => { // @covers FR-01.86
    const d = dir({ "41.json": JSON.stringify({ pid: 41, sessionId: ID }), "42.json": JSON.stringify({ pid: 42, sessionId: "other" }), "43.json": "{torn", "44.json": "null" });
    expect(await liveSessionPid(ID, { sessionsDir: d, isPidAlive: (p) => p !== 41 })).toBeNull();
    expect(await liveSessionPid(ID, { sessionsDir: path.join(d, "nope"), isPidAlive: () => true })).toBeNull();
  });
});
