import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "./cli-child-spawn.js";

vi.mock("./sw-decide.js", () => ({ SW_WRITE_TIMEOUT_MS: 1_000, swChangeFolder: async (project: string, id: string) => (id === "gone" ? project : "/w/one") }));
vi.mock("./sw-python.js", () => ({ swPython: { path: () => "python", refusal: () => "no python" }, NO_CWD_LOOKUP: {} }));

const { sendSwMessage, SwMessageUnknown } = await import("./sw-message.js");

const ends = (result: Partial<Awaited<ReturnType<CliChildSpawnFn>>>) => vi.fn<CliChildSpawnFn>(async () => ({ code: 0, stdout: "", stderr: "", ...result }));

describe("a message to the author of a 2.0 change", () => {
  it("runs sw message in the working copy with the text on standard input, never on the command line", async () => {
    const id = "0".repeat(31) + "a";
    const spawn = ends({ stdout: `{"message_id": "${id}"}\n` });
    await expect(sendSwMessage("/p", "one", "secret words", spawn)).resolves.toBe(id);
    await expect(sendSwMessage("/p", "one", "x", ends({ stdout: "Message recorded\n" }))).resolves.toBeNull();
    const [, args, options] = spawn.mock.calls[0]!;
    expect(args).toEqual(["-m", "sw", "message", "one"]);
    expect(options).toMatchObject({ cwd: "/w/one", input: "secret words" });
  });

  it("rejects with sw's refusal, says when it is not known whether it was recorded, and never writes to the main checkout", async () => {
    await expect(sendSwMessage("/p", "one", "x", ends({ code: 2, stderr: '{"step":"stop","reason":"The change is closed for messages"}' })))
      .rejects.toThrow("The change is closed for messages");
    await expect(sendSwMessage("/p", "one", "x", ends({ code: 1, spawnError: "timeout" }))).rejects.toBeInstanceOf(SwMessageUnknown);
    const spawn = ends({});
    await expect(sendSwMessage("/p", "gone", "x", spawn)).rejects.toThrow("working copy");
    expect(spawn).not.toHaveBeenCalled();
  });
});
