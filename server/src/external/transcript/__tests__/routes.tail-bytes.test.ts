/*
 * iterate-2026-12-23-transcript-memory-bound: the `tailBytes` query parameter
 * of GET /api/external/tasks/:id/transcript.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { SessionWatcher } from "../../../core/session-watcher.js";
import { createTranscriptRouter } from "../routes.js";

const UUID = "11111111-2222-3333-4444-555555555555";

// @covers FR-01.02
describe("GET transcript with tailBytes", () => {
  let projectsDir: string;
  beforeEach(() => {
    projectsDir = mkdtempSync(path.join(tmpdir(), "sw-route-bound-"));
    mkdirSync(path.join(projectsDir, "enc"), { recursive: true });
  });
  afterEach(() => {
    rmSync(projectsDir, { recursive: true, force: true });
  });

  function app(content: string) {
    writeFileSync(path.join(projectsDir, "enc", UUID + ".jsonl"), content, "utf-8");
    const task = { taskId: "t1", sessionUuid: UUID, state: "done" };
    const store = { get: () => task, patch: vi.fn(), persist: vi.fn() };
    const watcher = new SessionWatcher({ projectsDir });
    const spy = vi.spyOn(watcher, "readChunk");
    const root = new Hono().route(
      "/",
      createTranscriptRouter({ store: store as never, watcher, ptyManager: { get: () => undefined } }),
    );
    const get = async (query: string) => {
      const res = await root.request(`/api/external/tasks/t1/transcript${query}`);
      return { status: res.status, text: await res.text() };
    };
    return { get, spy };
  }

  const TEN = Array.from({ length: 10 }, (_, i) => `L00${i}\n`).join("");

  it("returns the cut tail and marks it", async () => {
    const { get } = app(TEN);
    const { chunk } = JSON.parse((await get("?fromByte=0&tailBytes=12")).text);
    expect(chunk).toMatchObject({ tail: true, fromByte: 40, toByte: 50, content: "L008\nL009\n" });
  });

  it("without the parameter the answer is today's, byte for byte", async () => {
    const { get } = app(TEN);
    const plain = (await get("?fromByte=0")).text;
    // Within the bound the same bytes come back, so no new field leaks in.
    expect((await get("?fromByte=0&tailBytes=1000")).text).toBe(plain);
    expect(plain).not.toContain('"tail"');
  });

  it.each(["0", "-5", "abc", "1.5", "", "12abc"])("rejects tailBytes=%s with 400", async (bad) => {
    const { get, spy } = app(TEN);
    expect((await get(`?fromByte=0&tailBytes=${bad}`)).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it("clamps a bound above the server maximum of 8 MiB", async () => {
    const { get, spy } = app(TEN);
    expect((await get("?fromByte=0&tailBytes=999999999999")).status).toBe(200);
    expect(spy.mock.calls[0][0].tailBytes).toBe(8 * 1024 * 1024);
  });
});
