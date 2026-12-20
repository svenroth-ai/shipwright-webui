import { describe, expect, it } from "vitest";
import { describePrewarmFailure } from "./prewarmIssue";

// @covers FR-01.28
describe("describePrewarmFailure", () => {
  it("shows the plain sentence for a task whose earlier terminal may still run", () => {
    const body = JSON.stringify({ error: "terminal_still_running", detail: "The earlier terminal of this task may still be running." });
    expect(describePrewarmFailure(409, body)).toBe("The earlier terminal of this task may still be running.");
  });

  // @covers FR-01.86
  it("too_many_chats shows the server's sentence with the count, else the fixed text", () => {
    const detail = "4 chats are working and the limit is 4. Wait for one to finish or stop one, then try again.";
    expect(describePrewarmFailure(409, JSON.stringify({ error: "too_many_chats", detail }))).toBe(detail);
    expect(describePrewarmFailure(409, JSON.stringify({ error: "too_many_chats" }))).toMatch(/Too many chats are working at once/);
  });

  it("keeps the generic form for every other failure", () => {
    expect(describePrewarmFailure(500, '{"error":"pty_spawn_failed"}')).toBe('prewarm 500: {"error":"pty_spawn_failed"}');
    expect(describePrewarmFailure(502, "")).toBe("prewarm 502");
  });
});
