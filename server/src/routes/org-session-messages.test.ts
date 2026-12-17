import { describe, expect, it } from "vitest";
import { ok, post, setup } from "./org-assistant-wizard.fixtures.js";

const root = "/api/org/assistants/session-messages";
const id = "12345678-1234-4123-8123-123456789abc";
const draft = { id, revision: 1, state: "draft", delivery: "unsent", assistant: "planner", text: "Please check the deadline.",
  destination: { client: "codex", project: "C:/Alpha", sessionId: id, expiresAt: "2030-01-01T00:00:00Z", identity: "internal" },
  evidence: { quote: "The release date changed.", digest: "internal", provenance: "work-outcome" } };
const headers = { headers: { "sec-fetch-site": "same-origin" } };

// @covers FR-01.85
describe("session message review", () => {
  it("reads open pages without exposing internal evidence fields or session proofs", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce(ok({ proposals: [draft], nextCursor: id }))
      .mockResolvedValueOnce(ok({ proposals: [{ ...draft, id: id.slice(0, -1) + "d" }] }));
    const result = await app.request(root + "/pending", headers);
    const body = await result.json();
    expect(body.proposals).toHaveLength(2);
    expect(JSON.stringify(body)).not.toContain("internal");
    expect(body.proposals[0]).toMatchObject({ approved: false, provenance: "work-outcome" });
    expect(runOperatorCli).toHaveBeenLastCalledWith("C:/lw", ["session", "message-list"],
      expect.objectContaining({ input: { sessionMessage: { view: "open", cursor: id } } }));
  });
  it("keeps a pending handoff separate from a confirmed receipt and hides pickup material", async () => {
    const { app, runOperatorCli } = setup();
    const sent = { ...draft, delivery: "handed-off", pickup: { tokenHash: "internal" } };
    runOperatorCli.mockResolvedValueOnce(ok({ proposals: [sent, { ...sent, assistant: "other", id: id.slice(0, -1) + "d" }] }))
      .mockResolvedValueOnce(ok({ proposals: [{ ...sent, delivery: "acknowledged" }] }));
    const path = root + "/pending?history=planner";
    const first = await (await app.request(path, headers)).json();
    expect(first.proposals).toHaveLength(1);
    expect(first.proposals[0].delivery).toBe("handed-off");
    expect(JSON.stringify(first)).not.toContain("internal");
    expect((await (await app.request(path, headers)).json()).proposals[0].delivery).toBe("acknowledged");
  });

  it("binds connection control and automatic permission to the selected assistant, target and revision", async () => {
    const { app, runOperatorCli } = setup();
    const path = root + "/planner/access";
    const target = "codex:" + id;
    const input = { revision: 4, target, action: "enable" };
    expect((await app.request(path, post({ ...input, kind: "automation", maxPerDay: 5 }))).status).toBe(400);
    expect((await app.request(path, post({ ...input, kind: "connection", target: "invalid" }))).status).toBe(400);
    expect(runOperatorCli).not.toHaveBeenCalled();
    runOperatorCli.mockResolvedValueOnce(ok({ id: "planner", target, configured: true, internal: "private" }))
      .mockResolvedValueOnce(ok({ id: "planner", target, revision: 5, enabled: true }))
      .mockResolvedValueOnce(ok({ id: "other", target, configured: true }));
    expect(await (await app.request(path, post({ ...input, kind: "connection" }))).json()).toEqual({ enabled: true });
    expect(runOperatorCli).toHaveBeenLastCalledWith("C:/lw", ["session", "message-connect", "planner"],
      expect.objectContaining({ input: { sessionMessage: input } }));
    expect((await app.request(path, post({ ...input, kind: "automation", maxPerDay: 2 }))).status).toBe(200);
    expect((await app.request(path, post({ ...input, kind: "connection" }))).status).toBe(502);
  });

  it("requires a verified queue response and never returns native pickup material", async () => {
    const { app, runOperatorCli } = setup();
    const path = root + "/" + id + "/review";
    const queued = { ...draft, revision: 2, approvedAt: "2026-12-17T09:00:00Z", pickupExpiresAt: "2026-12-17T09:30:00Z", delivery: "queued" };
    runOperatorCli.mockResolvedValueOnce(ok({ proposal: queued, pickupToken: "private" }))
      .mockResolvedValueOnce(ok({ proposal: { ...queued, delivery: "unsent" } }));
    const request = () => app.request(path, post({ revision: 1, action: "queue" }));
    expect(await (await request()).json()).toEqual({ saved: true });
    expect((await request()).status).toBe(502);
  });

  it("rejects a repeated page and an unknown source", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce(ok({ proposals: [draft], nextCursor: id })).mockResolvedValueOnce(ok({ proposals: [draft] }))
      .mockResolvedValueOnce(ok({ proposals: [{ ...draft, evidence: { ...draft.evidence, provenance: "unknown" } }] }));
    for (let i = 0; i < 2; i++) expect((await app.request(root + "/pending", headers)).status).toBe(503);
  });
  it("separates editing from approval, pins the revision and checks the result before reporting success", async () => {
    const { app, runOperatorCli } = setup();
    const review = (body: unknown) => app.request(root + "/" + id + "/review", post(body));
    expect((await review({ revision: 1, action: "send" })).status).toBe(400);
    expect((await review({ revision: 1, action: "approve", text: "Changed" })).status).toBe(400);
    expect(runOperatorCli).not.toHaveBeenCalled();
    runOperatorCli.mockResolvedValueOnce(ok({ proposal: { ...draft, revision: 2, text: "Updated" } }))
      .mockResolvedValueOnce(ok({ proposal: draft }));
    const edit = { revision: 1, action: "edit", text: "Updated" };
    expect((await review(edit)).status).toBe(200);
    expect(runOperatorCli).toHaveBeenCalledWith("C:/lw", ["session", "message-review", id],
      expect.objectContaining({ input: { sessionMessage: edit } }));
    expect((await review({ action: "approve", revision: 2 })).status).toBe(502);
  });
});
