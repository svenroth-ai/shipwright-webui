/*
 * wake-task.contract.test.ts — the `wakeTasks` section of start-in-terminal.contract.json (wake-session WU 4,
 * FR-01.78) agrees with the code that answers it: every refusal code the create gate and the close route write is
 * listed, every listed code is written, and the real close answer has exactly the listed fields.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { WAKE_CLOSE_ROUTE, createWakeCloseRouter } from "../external/assistant-start/wake-close.js";
import contractJson from "./start-in-terminal.contract.json" with { type: "json" };

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const wake = (contractJson as unknown as { wakeTasks: { create: { path: string; errors: Array<{ error: string; status: number }> }; close: { path: string; errors: Array<{ error: string; status: number }>; success: { fields: Record<string, string> } } } }).wakeTasks;
const text = (file: string) => readFileSync(path.join(SRC, file), "utf8");
const codes = (source: string, re: RegExp) => new Set([...source.matchAll(re)].map((m) => m[1]));

describe("the wakeTasks section of the start contract", () => {
  // @covers FR-01.78
  it("lists exactly the refusal codes the create gate and the create route write", () => {
    const written = new Set([...codes(text("external/tasks/wake-create.ts"), /refuse\(\d+, "([a-z_]+)"/g), ...codes(text("external/tasks/create.ts"), /error: "(task_list_locked)"/g)]);
    expect(new Set(wake.create.errors.map((e) => e.error))).toEqual(written);
    expect(wake.create.path).toBe("/api/external/tasks");
  });

  // @covers FR-01.78
  it("lists exactly the refusal codes the close route writes, on the path the route serves", () => {
    const written = codes(text("external/assistant-start/wake-close.ts"), /error: "([a-z_]+)"/g);
    expect(new Set(wake.close.errors.map((e) => e.error))).toEqual(written);
    expect(wake.close.path).toBe(WAKE_CLOSE_ROUTE.replace(":id", ":id"));
  });

  // @covers FR-01.78
  it("the real close answer and its refusals carry the listed fields and statuses", async () => {
    const row = { taskId: "t-1", state: "draft", leadTaskKind: "wake" };
    const store = { get: () => row as never, patch: () => row as never, persist: async () => {} };
    const app = new Hono().route("/", createWakeCloseRouter({ store, ptyManager: { get: () => undefined }, verifyToken: (p) => (p === "ok" ? { ok: true } : { ok: false, reason: "token_mismatch", message: "x" }) }));
    const url = "/api/external/tasks/t-1/wake-close";
    const done = await app.request(url, { method: "POST", headers: { "x-leadwright-daemon-token": "ok" } });
    expect(Object.keys((await done.json()) as object).sort()).toEqual(Object.keys(wake.close.success.fields).sort());
    for (const [headers, code] of [[{}, "daemon_token_required"], [{ "x-leadwright-daemon-token": "bad" }, "daemon_token_refused"]] as const) {
      const res = await app.request(url, { method: "POST", headers });
      expect(res.status).toBe(wake.close.errors.find((e) => e.error === code)!.status);
    }
  });
});
