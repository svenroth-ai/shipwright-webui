/*
 * routes.test.ts - POST /api/external/tasks/:id/view over HTTP (FR-01.86 unit 4, R-2, R-6, R-14).
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";

import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { endHandover } from "../../chat/handover-set.js";
import { registerTaskView } from "./routes.js";
import type { HandoverChat } from "./handover.js";

function app(opts: { origin?: boolean; view?: "terminal"; chatLive?: boolean } = {}) {
  const row = { taskId: "t1", sessionUuid: "u", cwd: "/x", pluginDirs: [], state: "draft", title: "T", projectId: "p", ...(opts.view ? { view: opts.view } : {}) } as ExternalTask;
  let live = opts.chatLive ?? false;
  const store = { get: (id: string) => (id === "t1" ? row : undefined), patch: (_id: string, p: Partial<ExternalTask>) => Object.assign(row, p), persist: async () => undefined };
  const chat: HandoverChat = { isLive: () => live, endTask: () => { live = false; }, facts: async () => ({ settingChat: true, ineligible: null, answerOpen: false }) };
  const a = new Hono();
  registerTaskView(a, { store: store as never, ptyManager: { get: () => undefined }, chat, originAllows: async () => opts.origin ?? true, waitMs: 50, pollMs: 5 });
  const post = (body: unknown, id = "t1") => a.request(`/api/external/tasks/${id}/view`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { post, row };
}

afterEach(() => endHandover("t1"));

describe("POST /api/external/tasks/:id/view", () => {
  // @covers FR-01.86
  it("rejects anything but chat or terminal with 400", async () => {
    const { post } = app();
    expect((await post({ view: "both" })).status).toBe(400);
    expect((await post({})).status).toBe(400);
  });

  // @covers FR-01.86
  it("switches to the terminal and back, answering with the task", async () => {
    const { post, row } = app({ chatLive: true });
    const toTerminal = await post({ view: "terminal" });
    expect(toTerminal.status).toBe(200);
    expect(((await toTerminal.json()) as { task: ExternalTask }).task.view).toBe("terminal");
    const toChat = await post({ view: "chat" });
    expect(toChat.status).toBe(200);
    expect(row.view).toBeUndefined();
  });

  // @covers FR-01.86
  it("the way to the chat needs the chat origin verdict; the way to the terminal does not", async () => {
    const refused = app({ origin: false, view: "terminal" });
    const res = await refused.post({ view: "chat" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "origin_refused" });
    expect(refused.row.view).toBe("terminal");
    const out = app({ origin: false });
    expect((await out.post({ view: "terminal" })).status).toBe(200);
  });

  // @covers FR-01.86
  it("an unknown task is 404", async () => {
    expect((await app().post({ view: "terminal" }, "nope")).status).toBe(404);
  });
});
