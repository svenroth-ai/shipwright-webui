import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appendLine, makeHarness, TRIAGE_HEADER, type Harness } from "./_triage-api-harness.js";

const triageId = "trg-aaaa1111";

describe("triage task back-references are project-scoped", () => {
  let h: Harness;
  let foreignTaskId: string;

  function post(operation: string, body: object = {}) {
    return h.app.request(`/api/triage/proj-a/${operation}`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ triageId, ...body }),
    });
  }

  beforeEach(async () => {
    h = await makeHarness({
      runTriageCli: async ({ itemId, operation, args }) => ({
        kind: "ok", operation,
        item: {
          id: itemId,
          ...(operation === "promote" ? { promotedTaskId: args[0]?.slice("--task-ref=".length), status: "promoted" } : {}),
        },
      }),
    });
    writeFileSync(h.triagePath, `${TRIAGE_HEADER}\n${appendLine(triageId)}\n`);
    foreignTaskId = h.store.create({
      title: "Other project's promotion", cwd: path.resolve(h.triagePath, "../../../project-b"),
      projectId: "proj-b", promotedFromTriageId: triageId,
    }).taskId;
  });
  afterEach(() => h.cleanup());

  // Checks AC03 (creation) and AC04 (recovery).
  // @covers FR-01.30
  it("creates and recovers the local task despite an identical foreign back-reference", async () => {
    const body = { priority: "P1", domain: "engineering", tags: [] };
    const response = await post("promote", body);
    expect(response.status).toBe(201);
    const { task: { taskId }, item, recovered } = await response.json();
    expect(taskId).not.toBe(foreignTaskId);
    expect(recovered).toBe(false);
    expect(item.promotedTaskId).toBe(`EXT:${taskId}`);
    expect(h.store.get(taskId)?.projectId).toBe("proj-a");

    const retry = await post("promote", body);
    expect(retry.status).toBe(201);
    expect(await retry.json()).toMatchObject({ task: { taskId }, recovered: true });
    expect(h.store.list()).toHaveLength(2);
  });

  // Checks AC06 (Dismiss and Snooze).
  // @covers FR-01.30
  it.each(["dismiss", "snooze"])("%s guards only against a partial promotion in the same project", async (operation) => {
    expect((await post(operation)).status).toBe(200);

    const own = h.store.create({
      title: "Local partial promotion", cwd: path.resolve(h.triagePath, "../.."),
      projectId: "proj-a", promotedFromTriageId: triageId,
    });
    const blocked = await post(operation);
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ error: "promote_in_progress", taskId: own.taskId });
  });
});
