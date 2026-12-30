import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import type { SwDocuments } from "../../core/sw-documents.js";
import type { SwSnapshot } from "../../core/sw-status-reader.js";
import { createSwTaskRouter, parseSwTaskId } from "./routes.js";

const ID = "sw:p1:invented-change";
const change = { id: "invented-change", intent: "Invented", next_step: "plan", reason: null, stop: null, open_decisions: null, delivery: null, unavailable: null };

function app(snapshot: SwSnapshot = { status: { schema_version: 1, changes: [change] }, error: null }) {
  const read = new Map<string, string | null>();
  const documents = {
    text: async (_p: string, id: string) => {
      const body = await Promise.resolve(id === "change:invented-change" ? "## Why" : null);
      read.set(id, body);
      return body;
    },
    peek: (_p: string, id: string) => (read.has(id) ? { body: read.get(id) ?? null } : null),
  } as unknown as SwDocuments;
  const router = createSwTaskRouter({
    getProjectById: (id) =>
      id === "p1" || id === "old"
        ? { id, name: id, path: "/p", settings: { shipwrightVersion: id === "p1" ? "2.0" : "1.0" } }
        : undefined,
    status: { read: () => snapshot },
    changes: { read: () => ({ change: { schema_version: 1, id: "invented-change", intent: "Invented" }, error: null }) },
    documents,
    hasEntry: () => true,
  });
  const whole = new Hono();
  whole.route("/", router);
  whole.all("*", (c) => c.text("reached the task routes", 418));
  return whole;
}
const get = async (path: string, a = app()) => {
  const res = await a.request(`/api/external/tasks/${path}`);
  return { status: res.status, body: (await res.json()) as Record<string, any> };
};

describe("the task page routes of a 2.0 change", () => {
  // @covers FR-01.66
  it("answers the change as a read-only task with an empty transcript", async () => {
    expect((await get(ID)).body.task).toMatchObject({ taskId: ID, title: "invented-change", readOnly: true });
    expect((await get(`${ID}/transcript`)).body.status).toBe("missing");
    expect((await get(`${ID}/session-info`)).body).toEqual({ status: "missing" });
    expect((await get(`${ID}/answers`)).body).toEqual({ answers: [] });
    const probe = await app().request(`/api/external/tasks/${ID}/session-file/probe`, { method: "POST", body: JSON.stringify({ paths: ["a.md"] }) });
    expect(await probe.json()).toEqual({ results: [{ openable: false, reason: "not_found" }] });
  });

  // @covers FR-01.66
  it("builds the Mission view from the export and serves the change's text", async () => {
    const one = app();
    expect((await get(`${ID}/mission-context`, one)).body.context.record.pending).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    const { body } = await get(`${ID}/mission-context`, one);
    expect(body.context.record.summary).toBe("Invented");
    expect(body.context.artifacts[0].detail.documentId).toBe("sw-spec");
    expect((await get(`${ID}/mission-context/documents/sw-spec`)).body.document.body).toBe("## Why");
    expect((await get(`${ID}/mission-context/documents/other`)).status).toBe(404);
  });

  // @covers FR-01.66
  it("refuses every writing request with a plain reason and lets no other route see the id", async () => {
    const writes: Array<[string, string]> = [["POST", "/launch"], ["POST", "/fork"], ["PATCH", ""], ["POST", "/close"], ["POST", "/backlog"], ["POST", "/reopen"], ["POST", "/column"], ["DELETE", ""], ["POST", "/view"], ["POST", "/answer"], ["POST", "/start-in-terminal"]];
    for (const [method, sub] of writes) {
      const res = await app().request(`/api/external/tasks/${ID}${sub}`, { method });
      expect([method, sub, res.status]).toEqual([method, sub, 409]);
      expect(((await res.json()) as { code: string }).code).toBe("sw_read_only");
    }
  });

  // @covers FR-01.66
  it("leaves stored tasks alone and knows no unlisted change, notice card or 1.0 project", async () => {
    expect((await app().request("/api/external/tasks/1234/launch", { method: "POST" })).status).toBe(418);
    expect((await app().request("/api/external/tasks")).status).toBe(418);
    expect((await get("sw:p1:unlisted")).status).toBe(404);
    expect((await get("sw:p1::status")).status).toBe(404);
    expect((await get("sw:old:invented-change")).status).toBe(404);
    expect(parseSwTaskId("sw:p1:-rf")).toBeNull();
  });

  // @covers FR-01.66
  it("opens the page while the project is still being read", async () => {
    const { body } = await get(ID, app({ status: null, error: null }));
    expect(body.task).toMatchObject({ taskId: ID, title: "invented-change", state: "idle", swPending: true });
    const failed = await get(ID, app({ status: null, error: "The status command failed." }));
    expect(failed.body.task.readOnlyNote).toContain("The status command failed.");
  });
});
