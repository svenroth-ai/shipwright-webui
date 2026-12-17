import { describe, expect, it } from "vitest";
import { describePrewarmFailure } from "./prewarmIssue";

// @covers FR-01.28
describe("describePrewarmFailure", () => {
  it("shows the plain sentence for a task whose earlier terminal may still run", () => {
    const body = JSON.stringify({ error: "terminal_still_running", detail: "The earlier terminal of this task may still be running." });
    expect(describePrewarmFailure(409, body)).toBe("The earlier terminal of this task may still be running.");
  });

  it("keeps the generic form for every other failure", () => {
    expect(describePrewarmFailure(500, '{"error":"pty_spawn_failed"}')).toBe('prewarm 500: {"error":"pty_spawn_failed"}');
    expect(describePrewarmFailure(502, "")).toBe("prewarm 502");
  });
});
