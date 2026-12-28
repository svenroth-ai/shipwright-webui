import { afterEach, expect, it, vi } from "vitest";
import { fetchAssistantWork, saveReviewRules, saveWorkPlan, workKey } from "./workApi";
import { fetchSharedSkills, saveSharedSkills, sharedSkillKey } from "./sharedSkillApi";

afterEach(() => vi.unstubAllGlobals());
function setup(...replies: Response[]) {
  const fetch = vi.fn(async () => replies.shift()!);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

// @covers FR-01.87
it("reads work through the guarded endpoint, distinguishes older installs and propagates a real failure", async () => {
  const data = { rev: 1, assignments: [], outputs: [], truncated: false, reviewRules: [] };
  const fetch = setup(
    Response.json(data),
    Response.json({ error: "work_reviews_unavailable" }, { status: 503 }),
    Response.json({ error: "leadwright_busy" }, { status: 429 }),
  );
  expect(workKey("planner")).toEqual(["assistant-work", "planner"]);
  expect(await fetchAssistantWork("planner")).toEqual(data);
  expect(await fetchAssistantWork("planner")).toBeNull();
  await expect(fetchAssistantWork("planner")).rejects.toMatchObject({ status: 429 });
  expect(fetch).toHaveBeenCalledWith(
    "/api/org/leads/planner/work",
    expect.objectContaining({ method: "POST", body: "{}" }),
  );
});

// @covers FR-01.87
it("binds process and review writes to the exact revision and preserves conflict", async () => {
  const fetch = setup(
    Response.json({ changed: true }),
    Response.json({ error: "conflict" }, { status: 412 }),
  );
  await saveReviewRules("planner", 2, []);
  await expect(saveWorkPlan("planner", 3, [])).rejects.toMatchObject({ status: 412 });
  expect(fetch.mock.calls).toEqual([
    [
      "/api/org/leads/planner/work/rules",
      expect.objectContaining({ method: "POST", body: '{"rev":2,"reviewRules":[]}' }),
    ],
    [
      "/api/org/leads/planner/work/plan",
      expect.objectContaining({ method: "POST", body: '{"rev":3,"workPlan":[]}' }),
    ],
  ]);
});

// @covers FR-01.87
it("reads shared references at collection and assistant scope and sends exact pins", async () => {
  const snapshot = { available: [], assigned: [], truncated: false, processOutline: [] };
  const pin = { name: "team/brief", sha256: "a".repeat(64) };
  const fetch = setup(
    Response.json(snapshot),
    Response.json({ error: "shared_skills_unavailable" }, { status: 503 }),
    Response.json({ error: "conflict" }, { status: 412 }),
    Response.json({ changed: true }),
    Response.json({ error: "conflict" }, { status: 412 }),
  );
  expect(sharedSkillKey()).toEqual(["assistant-shared-skills", "new"]);
  expect(await fetchSharedSkills()).toEqual(snapshot);
  expect(await fetchSharedSkills("planner")).toBeNull();
  await expect(fetchSharedSkills("planner")).rejects.toMatchObject({ status: 412 });
  await saveSharedSkills("planner", 3, [pin]);
  await expect(saveSharedSkills("planner", 3, [pin])).rejects.toMatchObject({ status: 412 });
  expect(fetch).toHaveBeenCalledWith(
    "/api/org/leads/planner/skill-references/save",
    expect.objectContaining({ body: JSON.stringify({ rev: 3, sharedSkills: [pin] }) }),
  );
});
