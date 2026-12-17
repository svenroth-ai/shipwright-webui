import { describe, expect, it } from "vitest";
import { makeAssistant } from "../test/leadwright-state-fixture.js";
import { ok, post, setup } from "./org-assistant-wizard.fixtures.js";

const path = "/api/org/assistants/planner/communication";
const browser = { headers: { "sec-fetch-site": "same-origin" } };
const change = { rev: 2, enabled: false, recipients: ["marketing"] };

function fixture(communication?: unknown) {
  const assistants = {
    planner: { ...makeAssistant("planner"), rev: 2, communication },
    marketing: makeAssistant("marketing", { name: "Marketing" }),
    other: makeAssistant("other", { name: "Marketing" }),
    retired: { ...makeAssistant("retired"), status: "archived" },
  };
  const api = setup({ readState: () => ({ ok: true, state: { schemaVersion: 1, assistants } as never }) });
  api.checkContract.mockResolvedValue(ok({ commands: ["state update <id> --group communication --if-match <rev> --stdin"] }));
  return api;
}

// @covers FR-01.85
describe("assistant communication permissions", () => {
  it("distinguishes names, omits archived grants and defaults to replies only", async () => {
    const { app } = fixture();
    const res = await app.request(path, browser);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ rev: 2, enabled: true, recipients: [], people: [
      { id: "marketing", name: "Marketing (marketing)" }, { id: "other", name: "Marketing (other)" },
    ] });
    const saved = fixture({ enabled: false, recipients: ["retired", "marketing"] });
    expect(await (await saved.app.request(path, browser)).json()).toMatchObject(change);
    expect((await fixture({}).app.request(path, browser)).status).toBe(503);
  });

  it("does not claim default permissions with an older installation", async () => {
    const { app, router, checkContract } = fixture();
    expect((await router.request(path, browser)).status).toBe(403);
    expect(checkContract).not.toHaveBeenCalled();
    checkContract.mockResolvedValueOnce(ok({ commands: [] }));
    expect((await app.request(path, browser)).status).toBe(501);
  });

  it("rejects invalid grants and unmarked requests before writing", async () => {
    const { app, router, runOperatorCli } = fixture();
    expect((await router.request(path, post(change))).status).toBe(403);
    for (const recipients of [["planner"], ["you"], ["other", "other"], ["a/b"]]) {
      expect((await app.request(path, post({ ...change, recipients }))).status).toBe(400);
    }
    expect(runOperatorCli).not.toHaveBeenCalled();
  });

  it("keeps recipients while off and pins the revision", async () => {
    const { app, runOperatorCli } = fixture();
    runOperatorCli.mockResolvedValueOnce(ok({ id: "planner" }));
    expect((await app.request(path, post(change))).status).toBe(200);
    expect(runOperatorCli).toHaveBeenCalledExactlyOnceWith("C:/lw",
      ["state", "update", "planner", "--group", "communication", "--if-match", "2"],
      expect.objectContaining({ input: { change: { communication: { enabled: false, recipients: ["marketing"] } } } }));
  });

  it("never retries uncertain writes or conflicts", async () => {
    const { app, runOperatorCli } = fixture();
    runOperatorCli.mockResolvedValueOnce({ kind: "refused" } as never).mockResolvedValueOnce(ok({ id: "other" }));
    expect((await app.request(path, post(change))).status).toBe(409);
    expect((await app.request(path, post(change))).status).toBe(502);
    expect(runOperatorCli).toHaveBeenCalledTimes(2);
  });
});
