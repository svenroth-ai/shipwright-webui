import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { registerLearningReviewRoute } from "./org-learning-review.js";
import { learningReviewRequest, learningReviewReply } from "./org-learning-review-contract.js";
import { ok } from "./org-assistant-wizard.fixtures.js";
import type { SkillWriteRouteDeps } from "./org-skill-write.js";

const url = "/api/org/assistant-chats/review";
const conversationId = "11111111-1111-4111-8111-111111111111";
const session = {
  conversationId,
  references: [{ id: "L2", fingerprint: "b".repeat(32) }],
  review: { replyDigest: "c".repeat(32), open: true, recommendations: [{ id: "L2", action: "edit", reason: "Clarify", wording: "Keep focus visible.", topic: "Keyboard" }] },
};
const reply = { revision: 4, session, stale: true, omitted: 1, conversationStarted: true };
const save = { action: "reviewSave", assistantId: "designer", revision: 4, session };
const read = { action: "reviewRead", assistantId: "designer" };
function setup(allowed = true) {
  const app = new Hono();
  const run = vi.fn().mockResolvedValue(ok({ chat: reply }));
  registerLearningReviewRoute(app, { honoHost: "127.0.0.1", leadsRoot: "C:/synthetic", leadwrightCheckoutRoot: "C:/lw",
    operatorGuard: async (c, next) => { if (!allowed) return c.json({ error: "forbidden" }, 403); await next(); },
    runOperatorCli: run } as unknown as SkillWriteRouteDeps);
  const post = (body: unknown, site = "same-origin") => app.request(url, { method: "POST", headers: { host: "localhost", "content-type": "application/json", "sec-fetch-site": site }, body: JSON.stringify(body) });
  return { post, run };
}
describe("durable learning review contract", () => {
  it("preserves partial results and validates exact revision and legacy boundaries", () => {
    expect(learningReviewReply(reply)).toEqual(reply);
    expect(learningReviewRequest(save)).toEqual(save);
    expect(learningReviewRequest({ ...save, revision: 0, importLegacy: true })).not.toBeNull();
    expect(learningReviewRequest({ ...save, importLegacy: true })).toBeNull();
    expect(learningReviewRequest({ ...save, revision: 0, session: null, importLegacy: true })).toBeNull();
    expect(learningReviewRequest({ ...save, session: { ...session, review: { ...session.review, chosen: ["L2"] } } })).toBeNull();
    expect(learningReviewReply({ ...reply, session: { ...session, references: [] } })).toBeNull();
    expect(learningReviewReply({ ...reply, omitted: 101 })).toBeNull();
  });
  it("uses the native capability for read and CAS save, refuses cross site and unsupported installs", async () => {
    const { post, run } = setup();
    expect((await post(read, "cross-site")).status).toBe(403);
    expect((await setup(false).post(read)).status).toBe(403);
    expect((await post({ ...save, revision: -1 })).status).toBe(400);
    expect(run).not.toHaveBeenCalled();
    const response = await post(read);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(reply);
    expect((await post(save)).status).toBe(200);
    expect(run).toHaveBeenLastCalledWith("C:/lw", ["assistant", "chat"], expect.objectContaining({ requiredLearningReviewVersion: 1, input: { chat: save } }));
    run.mockResolvedValueOnce({ kind: "transport_failed", code: "command_unsupported" });
    expect(await (await post(read)).json()).toEqual({ error: "learning_review_unsupported" });
    run.mockResolvedValueOnce(ok({ chat: { ...reply, revision: -1 } }));
    expect((await post(read)).status).toBe(502);
  });
});
