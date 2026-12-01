import { afterEach, describe, expect, it, vi } from "vitest";

import { cliErrorText, fetchAssistantSkillText } from "./assistantApi";
import { ApiError } from "./externalApi";

function respond(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("assistantApi (assistant-sessions WU 14B)", () => {
  // @covers FR-01.71
  it("fetchAssistantSkillText returns the text and calls the skill route with the id encoded", async () => {
    respond(200, { skill: "planner", text: "# Planner" });
    expect(await fetchAssistantSkillText("planner")).toBe("# Planner");
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/org/leads/planner/skill");
  });

  // @covers FR-01.71
  it("keeps a 404 as an ApiError (the viewer's not-found state) and turns other failures into plain words", async () => {
    respond(404, { error: "not_found", message: "skill missing" });
    await expect(fetchAssistantSkillText("planner")).rejects.toBeInstanceOf(ApiError);
    respond(503, { error: "leadwright_not_configured" });
    await expect(fetchAssistantSkillText("planner")).rejects.toThrow("the Leadwright checkout is not configured for the Command Center");
    respond(422, { error: "validation", reason: "skill-md-too-large" });
    await expect(fetchAssistantSkillText("planner")).rejects.toThrow("the SKILL.md is larger than Leadwright shows (128 KiB)");
  });

  // @covers FR-01.71
  it("cliErrorText names transport and contract failures and falls back to the code", () => {
    expect(cliErrorText(new ApiError("leadwright_transport_failed", 502, {}))).toBe("Leadwright did not answer");
    expect(cliErrorText(new ApiError("leadwright_contract_mismatch", 502, {}))).toMatch(/another version/);
    expect(cliErrorText(new ApiError("busy", 409, {}))).toBe("busy");
    expect(cliErrorText(new ApiError("invalid_state", 409, {}))).toMatch(/state file is damaged/);
    expect(cliErrorText(new ApiError("not_found", 404, { reason: "skill-not-found" }))).toMatch(/no SKILL\.md/);
    expect(cliErrorText(new ApiError("leadwright_failed", 502, { reason: "skill-check-root-unset" }))).toBe("control checks are not set up in Leadwright");
    expect(cliErrorText(new ApiError("leadwright_failed", 502, { reason: "new-reason" }))).toBe("leadwright_failed (new-reason)");
    expect(cliErrorText(new Error("boom"))).toBe("boom");
  });
});
