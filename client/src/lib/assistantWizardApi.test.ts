/*
 * assistantWizardApi.test.ts — the wizard's error copy (assistant-sessions
 * WU 9A, B2 review carry-over): only a network failure says the server could
 * not be reached; "nothing was written" only for a refusal before the write;
 * a write that happened or may have happened says so.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { NetworkError, postSkillCheckTask, wizardErrorText, writeOutcomeUnknown } from "./assistantWizardApi";
import { ApiError } from "./externalApi";

const api = (code: string, status: number, payload: Record<string, unknown> = {}) => new ApiError(code, status, { error: code, ...payload });

describe("wizardErrorText", () => {
  // @covers FR-01.73
  it("network failure vs neutral refusal vs a write that happened or may have happened", () => {
    expect(wizardErrorText(new NetworkError(), true)).toMatch(/^Couldn't reach the server/);
    expect(wizardErrorText(api("invalid_state", 409), true)).toBe("The server refused (invalid_state). Nothing was written.");
    expect(wizardErrorText(api("leadwright_failed", 502, { applied: true, outcomeUnknown: false }), true)).toMatch(/applied it but reported a failure/);
    expect(wizardErrorText(api("leadwright_reply_invalid", 502, { outcomeUnknown: true }), true)).toMatch(/not known whether this was applied/);
    // A 5xx without either signal is not claimed as "nothing was written".
    expect(wizardErrorText(api("something_else", 500), true)).not.toMatch(/Nothing was written/);
    expect(wizardErrorText(api("busy", 409, { retryable: true }), true)).toBe("Leadwright is busy right now. Nothing was written. Try again in a moment.");
  });
});

describe("writeOutcomeUnknown (WU 14C, from the WU 9B re-review)", () => {
  // @covers FR-01.73
  it("only an answer this server marked itself, or a 4xx, says nothing was written; a proxy's page or a restart mid-request does not", () => {
    expect(writeOutcomeUnknown(new NetworkError())).toBe(true);
    expect(writeOutcomeUnknown(api("leadwright_failed", 502, { applied: true }))).toBe(true);
    expect(writeOutcomeUnknown(api("leadwright_reply_invalid", 502, { outcomeUnknown: true }))).toBe(true);
    // The decoder's fallback for a body that is not JSON: a gateway's 502/504 page, a server that restarted.
    expect(writeOutcomeUnknown(api("HTTP 502", 502))).toBe(true);
    expect(writeOutcomeUnknown(api("HTTP 504", 504))).toBe(true);
    // Route-marked refusals and 4xx: nothing was written.
    expect(writeOutcomeUnknown(api("leadwright_not_configured", 503))).toBe(false);
    expect(writeOutcomeUnknown(api("denied", 403))).toBe(false);
    expect(writeOutcomeUnknown(api("HTTP 404", 404))).toBe(false);
    expect(writeOutcomeUnknown(new Error("boom"))).toBe(false);
  });
});

describe("a 2xx answer that is not JSON", () => {
  afterEach(() => vi.unstubAllGlobals());

  // @covers FR-01.73
  it("is an unknown outcome, never read as 'nothing written'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>ok</html>", { status: 200 })));
    const err = await postSkillCheckTask("writer", true).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("unreadable_reply");
    expect(writeOutcomeUnknown(err)).toBe(true);
  });
});
