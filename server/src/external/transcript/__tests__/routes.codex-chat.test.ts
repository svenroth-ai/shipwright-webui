/*
 * routes.codex-chat.test.ts — a Codex chat runs without a terminal and writes no Claude JSONL, so the transcript poll
 * must not call it idle while its chat lives (FR-01.86).
 */
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";

import { installChatRuntime } from "../../../chat/chat-registry.js";
import type { SdkSessionsStore } from "../../../core/sdk-sessions-store.js";
import { createTranscriptRouter } from "../routes.js";

function app(row: Record<string, unknown>) {
  const store = { get: () => row, patch: (_id: string, p: object) => void Object.assign(row, p), persist: async () => undefined };
  const watcher = { readChunk: async () => ({ status: "missing" }) };
  return new Hono().route("/", createTranscriptRouter({ store: store as unknown as SdkSessionsStore, watcher: watcher as never, ptyManager: { get: () => undefined } }));
}

afterEach(() => installChatRuntime(null));

describe("the transcript poll of a Codex chat task", () => {
  it.each([[true, "active"], [false, "idle"]])("with a chat running: %s -> %s", async (live, state) => { // @covers FR-01.86
    const row = { taskId: "t1", runtime: "codex", sessionUuid: "s", state: "active" };
    installChatRuntime({ isLive: () => live, endTask: () => undefined });
    await app(row).request("/api/external/tasks/t1/transcript");
    expect(row.state).toBe(state);
  });
});
