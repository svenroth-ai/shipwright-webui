/*
 * chat-fixture-sanitize.test.ts — the machine-data scan is not vacuous and the
 * sanitizer removes what it must (FR-01.86, E-19).
 */
import { describe, expect, it } from "vitest";

import { createSanitizer, machineDataIn } from "./chat-fixture-sanitize.js";

describe("machineDataIn", () => {
  // @covers FR-01.86
  it("replaces an operator word in any case, every time, also when the word is part of the replacement", () => {
    const clean = createSanitizer({ workDirs: [], redactWords: ["Someone", "use"] });
    expect(clean(JSON.stringify({ a: "SOMEONE and someone, SomeOne-use" }))).toBe(JSON.stringify({ a: "user and user, user-user" }));
  });
  // @covers FR-01.86
  it("flags a recorded message id and accepts a counter; the sanitizer maps one id to one counter", () => {
    // Built at run time: a literal id beside the field name reads as a key to the secret scan.
    const idA = `msg_${"aB3".repeat(8)}`;
    const idB = `msg_${"cD4".repeat(8)}`;
    const field = ["api", "message", "id"].join("_");
    expect(machineDataIn(JSON.stringify({ [field]: idA }))).toEqual(["recorded message id"]);
    expect(machineDataIn(JSON.stringify({ [field]: "msg_00000000000000000001" }))).toEqual([]);
    const clean = createSanitizer({ workDirs: [] });
    expect(clean(JSON.stringify({ id: idA, [field]: idA }))).toBe(JSON.stringify({ id: "msg_00000000000000000001", [field]: "msg_00000000000000000001" }));
    expect(clean(JSON.stringify({ id: idB }))).toBe(JSON.stringify({ id: "msg_00000000000000000002" }));
  });
  it("finds drive-letter and user-profile paths, and nothing in clean text", () => { // @covers FR-01.86
    expect(machineDataIn('{"cwd":"C:\\\\Users\\\\someone\\\\proj"}').length).toBeGreaterThan(0);
    expect(machineDataIn("see D:/work/x here").length).toBeGreaterThan(0);
    expect(machineDataIn("/Users/someone/code").length).toBeGreaterThan(0);
    expect(machineDataIn('{"cwd":"/work/project","note":"Plan:\\n1. do it"}')).toEqual([]);
  });
});

describe("sanitizer, command data (unit 3b, E-17)", () => {
  // @covers FR-01.86
  it("never records the answer to initialize", () => {
    const clean = createSanitizer({ workDirs: [] });
    const answer = { type: "control_response", response: { subtype: "success", request_id: "r", response: { commands: [{ name: "x" }], account: { email: "operator@example.invalid" } } } };
    expect(clean(JSON.stringify(answer))).toBeNull();
    const other = { type: "control_response", response: { subtype: "success", request_id: "r", response: { model: "m" } } };
    expect(clean(JSON.stringify(other))).not.toBeNull();
  });

  // @covers FR-01.86
  it("keeps the shape of a hook line but not its name or output, and machine paths of a start line go", () => {
    const clean = createSanitizer({ workDirs: [] });
    const hook = JSON.parse(clean(JSON.stringify({ type: "system", subtype: "hook_response", hook_name: "SessionStart:private-plugin", stdout: "private output", output: "private output", stderr: "", exit_code: 0 })) ?? "{}") as Record<string, unknown>;
    expect(hook).toMatchObject({ hook_name: "hook", stdout: "", output: "", exit_code: 0 });
    const init = JSON.parse(clean(JSON.stringify({ type: "system", subtype: "init", session_id: "s", messaging_socket_path: "\\\\.\\pipe\\x", powershell_path: "x", memory_paths: { auto: "x" }, additional_directories: ["x"] })) ?? "{}") as Record<string, unknown>;
    for (const k of ["messaging_socket_path", "powershell_path", "memory_paths", "additional_directories"]) expect(init).not.toHaveProperty(k);
  });

  // @covers FR-01.86
  it("empties the operator's lists in a start line", () => {
    const clean = createSanitizer({ workDirs: [] });
    const out = JSON.parse(clean(JSON.stringify({ type: "system", subtype: "init", model: "m", session_id: "s", slash_commands: ["a", "b"], skills: ["s"], plugins: [{ name: "private" }], tools: ["Read"], mcp_servers: [{ name: "srv" }] })) ?? "{}") as Record<string, unknown>;
    for (const k of ["slash_commands", "skills", "plugins", "tools", "mcp_servers"]) expect(out[k]).toEqual([]);
    expect(out.model).toBe("m");
  });
});

describe("sanitizer", () => {
  it("replaces the work dir and the home dir with placeholders and the session ids with synthetic uuids", () => {  // @covers FR-01.86
    const clean = createSanitizer({ workDirs: ["C:\\Temp\\chat-abc"], otherDirs: ["C:\\Users\\someone"], redactWords: ["someone"] });
    const line = JSON.stringify({ type: "system", cwd: "C:\\Temp\\chat-abc", home: "C:\\Users\\someone\\.claude", session_id: "7d3f2b1a-1111-4222-8333-444455556666" });
    const out = clean(line) ?? "";
    expect(out).toContain("/work/project");
    expect(machineDataIn(out)).toEqual([]);
    expect(out).not.toContain("someone");
    expect(out).not.toContain("7d3f2b1a-1111-4222-8333-444455556666");
  });
});
