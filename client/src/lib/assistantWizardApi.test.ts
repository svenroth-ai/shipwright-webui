/*
 * assistantWizardApi.test.ts — the wizard's error copy (assistant-sessions
 * WU 9A, B2 review carry-over): only a network failure says the server could
 * not be reached; "nothing was written" only for a refusal before the write;
 * a write that happened or may have happened says so.
 */
import { describe, expect, it } from "vitest";

import { NetworkError, wizardErrorText } from "./assistantWizardApi";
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
