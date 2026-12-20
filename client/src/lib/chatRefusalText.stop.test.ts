/*
 * The chat_still_running text and the prewarm / launch refusal texts (FR-01.86 unit 4, R-18).
 */
import { describe, expect, it } from "vitest";

import { errorText, hasRefusalText } from "./chatRefusalText";
import { describePrewarmFailure } from "./prewarmIssue";
import { launchErrorText, launchRefusalTask } from "./launchResult";

describe("refusal texts", () => {
  // @covers FR-01.86
  it("chat_still_running says nothing was changed", () => {
    expect(errorText("chat_still_running")).toBe("The chat did not stop in time, so nothing was changed. Try again in a moment.");
  });

  // @covers FR-01.86
  it.each(["chat_view", "chat_session_running", "view_switching", "view_switch_needs_confirm", "chat_still_running", "view_not_saved"])("a prewarm refused with %s shows its text, not raw JSON", (code) => {
    expect(hasRefusalText(code)).toBe(true);
    expect(describePrewarmFailure(409, JSON.stringify({ error: code }))).toBe(errorText(code));
  });

  // @covers FR-01.86
  it("terminal_still_running keeps its server sentence and chat_target its own line", () => {
    expect(describePrewarmFailure(409, JSON.stringify({ error: "terminal_still_running", detail: "wait please" }))).toBe("wait please");
    expect(describePrewarmFailure(409, JSON.stringify({ error: "chat_target" }))).toContain("runs as a chat");
    expect(describePrewarmFailure(500, "boom")).toBe("prewarm 500: boom");
  });
});

describe("a launch answered view_not_saved", () => {
  const err = new Error('HTTP 409 /launch: {"error":"view_not_saved","task":{"taskId":"t1","view":"terminal"}}');

  // @covers FR-01.86
  it("carries the stored task and has a text", () => {
    expect(launchRefusalTask(err)).toEqual({ taskId: "t1", view: "terminal" });
    expect(launchErrorText(err)).toBe(errorText("view_not_saved"));
    expect(launchRefusalTask(new Error('HTTP 409 /launch: {"error":"chat_view"}'))).toBeNull();
    expect(launchRefusalTask(new Error("plain"))).toBeNull();
  });
});
