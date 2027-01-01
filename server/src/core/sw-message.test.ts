import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "./cli-child-spawn.js";

vi.mock("./sw-decide.js", () => ({ SW_WRITE_TIMEOUT_MS: 1_000, swChangeFolder: async (project: string, id: string) => (id === "gone" ? project : "/w/one") }));
vi.mock("./sw-python.js", () => ({ swPython: { path: () => "python", refusal: () => "no python" }, NO_CWD_LOOKUP: {} }));

const { sendSwMessage, swMessageKey, SwMessageUnknown, SW_MESSAGE_REPEAT_TIMEOUT_MS, SW_MESSAGE_RETRIES } = await import("./sw-message.js");

const ends = (result: Partial<Awaited<ReturnType<CliChildSpawnFn>>>) => vi.fn<CliChildSpawnFn>(async () => ({ code: 0, stdout: "", stderr: "", ...result }));

describe("a message to the author of a 2.0 change", () => {
  it("runs sw message in the working copy under an identifier made here, the text on standard input only", async () => {
    const spawn = ends({ stdout: "{}\n" });
    const first = await sendSwMessage("/p", "one", "secret words", spawn);
    const second = await sendSwMessage("/p", "one", "secret words", spawn);
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).not.toBe(first);
    const [, args, options] = spawn.mock.calls[0]!;
    expect(args).toEqual(["-m", "sw", "message", "one", "--id", first]);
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

describe("a call that was cut off", () => {
  const id = "ab".repeat(16);
  const CUT = { code: 1, spawnError: "timeout" };
  const OLD = { code: 2, stderr: '{"step":"stop","reason":"Use sw message ID with UTF-8 text on standard input"}' };
  const script = (...results: Partial<Awaited<ReturnType<CliChildSpawnFn>>>[]) =>
    vi.fn<CliChildSpawnFn>(async () => ({ code: 0, stdout: "", stderr: "", ...results.shift() }));
  const calls = (spawn: ReturnType<typeof script>) => spawn.mock.calls.map(([, args, options]) => [args.slice(3), options.input]);
  const failed = (spawn: ReturnType<typeof script>) => sendSwMessage("/p", "one", "words", spawn, id).then(
    () => { throw new Error("resolved"); }, (err: unknown) => err as InstanceType<typeof SwMessageUnknown>);
  const withId = [["one", "--id", id], "words"];

  it("is repeated with the same identifier and the same text until sw answers", async () => {
    const spawn = script(CUT, CUT, { stdout: `{"message_id": "${id}"}\n` });
    await expect(sendSwMessage("/p", "one", "words", spawn, id)).resolves.toBe(id);
    expect(calls(spawn)).toEqual([withId, withId, withId]);
  });

  it("is repeated under a shorter limit than the first call, longer than sw waits for its lock", async () => {
    const spawn = script(CUT, CUT, CUT);
    await failed(spawn);
    expect(SW_MESSAGE_REPEAT_TIMEOUT_MS).toBe(75_000);
    expect(spawn.mock.calls.map(([, , options]) => options.timeoutMs)).toEqual([1_000, 75_000, 75_000]);
  });

  it("is sent once without an identifier where the repeat says sw takes none", async () => {
    const spawn = script(CUT, OLD, { stdout: "Message recorded\n" });
    await expect(sendSwMessage("/p", "one", "words", spawn, id)).resolves.toBeNull();
    expect(calls(spawn)).toEqual([withId, withId, [["one"], "words"]]);
    expect(spawn.mock.calls[2]![2].timeoutMs).toBe(1_000);
  });

  it("is a refusal, not an old sw, where the reason only contains the old sentence", async () => {
    const spawn = script({ code: 2, stderr: '{"step":"stop","reason":"Commit failed: Use sw message ID with UTF-8 text on standard input"}' }, {});
    const err = await failed(spawn);
    expect(err).not.toBeInstanceOf(SwMessageUnknown);
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it("is repeated twice at most, then says it is not known, under that identifier", async () => {
    const spawn = script(CUT, CUT, CUT, {});
    const err = await failed(spawn);
    expect(SW_MESSAGE_RETRIES).toBe(2);
    expect(err).toBeInstanceOf(SwMessageUnknown);
    expect(err.messageId).toBe(id);
    expect(err.message).toContain("not known");
    expect(spawn).toHaveBeenCalledTimes(3);
  });

  it("stays not known where the repeat is refused", async () => {
    const err = await failed(script(CUT, { code: 2, stderr: '{"step":"stop","reason":"Commit pending changes"}' }));
    expect(err).toBeInstanceOf(SwMessageUnknown);
    expect(err.messageId).toBe(id);
    expect(err.message).toContain("Commit pending changes");
  });

  it("is sent once without an identifier to a sw that takes none", async () => {
    const spawn = script(OLD, { stdout: "Message recorded\n" });
    await expect(sendSwMessage("/p", "one", "words", spawn, id)).resolves.toBeNull();
    expect(calls(spawn)).toEqual([withId, [["one"], "words"]]);
  });

  it("is not repeated where sw takes no identifier, and claims none", async () => {
    const spawn = script(OLD, CUT, {});
    const err = await failed(spawn);
    expect(err).toBeInstanceOf(SwMessageUnknown);
    expect(err.messageId).toBeUndefined();
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it("is a refusal where that older sw refuses the message", async () => {
    const err = await failed(script(OLD, { code: 2, stderr: '{"step":"stop","reason":"The change is closed for messages"}' }));
    expect(err).not.toBeInstanceOf(SwMessageUnknown);
    expect(err.message).toBe("The change is closed for messages");
  });
});

describe("the identifier of a chat message", () => {
  it("is the same for the same task and client id, and differs with either", () => {
    const key = swMessageKey("sw:p:one", "c-1");
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(swMessageKey("sw:p:one", "c-1")).toBe(key);
    expect(swMessageKey("sw:p:one", "c-2")).not.toBe(key);
    expect(swMessageKey("sw:p:two", "c-1")).not.toBe(key);
  });
});
