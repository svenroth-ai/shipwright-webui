/*
 * chat-commands.test.ts — the pure command filter, the clear check and the folder memory
 * (FR-01.86, unit 3b, E-2, E-3, E-6, E-8).
 */
import { describe, expect, it } from "vitest";

import { isClearCommand } from "./chat-clear-check.js";
import { CommandMemory, commandKey, MAX_FOLDERS } from "./chat-command-memory.js";
import { COMMAND_LIMITS, readCommands } from "./chat-commands.js";

const entry = (name: unknown, over: Record<string, unknown> = {}) => ({ name, description: `about ${String(name)}`, argumentHint: "", ...over });
const names = (response: unknown): string[] | null => readCommands(response)?.commands.map((c) => c.name) ?? null;

describe("readCommands reads only response.commands (E-2)", () => {
  // @covers FR-01.86
  it("returns null, meaning no list, for anything that is not an object with a commands array", () => {
    for (const bad of [null, undefined, "x", 7, [], {}, { commands: "x" }, { commands: { a: 1 } }]) expect(readCommands(bad)).toBeNull();
  });

  // @covers FR-01.86
  it("a valid empty array is an empty set, not null", () => {
    expect(readCommands({ commands: [] })).toMatchObject({ commands: [] });
  });

  // @covers FR-01.86
  it("keeps only entries with a well-formed name of 1 to 120 characters", () => {
    const ok = "a".repeat(COMMAND_LIMITS.name);
    const res = { commands: [entry("good"), entry("pl:ug.in-x_1"), entry(""), entry("-lead"), entry("has space"), entry("sl/ash"), entry("a".repeat(121)), entry(ok), entry(7), entry(null), "str", null, entry("<b>x</b>")] };
    expect(names(res)).toEqual([ok, "good", "pl:ug.in-x_1"].sort());
  });

  // @covers FR-01.86
  it("clips description to 200 and hint to 80 characters and removes control characters", () => {
    const [c] = readCommands({ commands: [{ name: "x", description: `a\u0000b\u001b${"d".repeat(300)}`, argumentHint: `h\n${"h".repeat(200)}` }] })!.commands;
    expect(c!.description.length).toBe(200);
    expect(Array.from(c!.description).some((ch) => (ch.codePointAt(0) as number) < 0x20)).toBe(false);
    expect(c!.argumentHint.length).toBe(80);
    expect(c!.argumentHint).not.toContain("\n");
  });

  // @covers FR-01.86
  it("reads at most 1000 entries, offers at most 500, sorted by name, no duplicates", () => {
    const many = Array.from({ length: 1200 }, (_, i) => entry(`c${String(i).padStart(4, "0")}`));
    const set = readCommands({ commands: [entry("c0001", { description: "later duplicate" }), ...many] })!;
    expect(set.commands).toHaveLength(COMMAND_LIMITS.offered);
    const sorted = set.commands.map((c) => c.name);
    expect(sorted).toEqual(sorted.toSorted());
    expect(new Set(set.commands.map((c) => c.name)).size).toBe(set.commands.length);
    expect(names({ commands: [...Array.from({ length: 1000 }, (_, i) => entry(`z${i}`)), entry("beyond-the-read-cap")] })).not.toContain("beyond-the-read-cap");
  });
});

describe("what is offered (E-3)", () => {
  // @covers FR-01.86
  it("offers every non-built-in and only the proven built-ins", () => {
    const res = { commands: [entry("compact", { builtin: true }), entry("context", { builtin: true }), entry("usage", { builtin: true }), entry("effort", { builtin: true }), entry("mcp", { builtin: true }), entry("model", { builtin: true }), entry("config", { builtin: true }), entry("rename", { builtin: true }), entry("doctor", { builtin: true }), entry("logout", { builtin: true }), entry("my-skill"), entry("plug:cmd")] };
    expect(names(res)).toEqual(["compact", "context", "effort", "mcp", "my-skill", "plug:cmd", "usage"]);
  });

  // @covers FR-01.86
  it("never offers clear, reset or new in any case, nor an alias Claude reports for clear", () => {
    const res = { commands: [entry("clear", { builtin: true, aliases: ["reset", "new", "wipe"] }), entry("Reset"), entry("NEW"), entry("wipe"), entry("keep")] };
    const set = readCommands(res)!;
    expect(set.commands.map((c) => c.name)).toEqual(["keep"]);
    expect(set.clearNames).toEqual(expect.arrayContaining(["clear", "reset", "new", "wipe"]));
  });

  // @covers FR-01.86
  it("labels the kind: built-in flag, source project, everything else a skill", () => {
    const set = readCommands({ commands: [entry("compact", { builtin: true }), entry("mine", { source: "project" }), entry("s"), entry("p", { source: "plugin" })] })!;
    expect(Object.fromEntries(set.commands.map((c) => [c.name, c.kind]))).toEqual({ compact: "builtin", mine: "project", s: "skill", p: "skill" });
  });

  // @covers FR-01.86
  it("the wire entry carries exactly name, description, argumentHint and kind", () => {
    const [c] = readCommands({ commands: [{ ...entry("x"), email: "a@b.example", path: "C:\\Users\\x", pid: 12 }] })!.commands;
    expect(Object.keys(c!).sort()).toEqual(["argumentHint", "description", "kind", "name"]);
  });
});

describe("the clear check is static (E-8)", () => {
  // @covers FR-01.86
  it.each([["/clear"], ["  /clear"], ["\n/CLEAR now"], ["/reset"], ["/New"], ["/clear\ttext"]])("%j is a clear command", (text) => {
    expect(isClearCommand(text)).toBe(true);
  });

  // @covers FR-01.86
  it.each([["clear"], ["please /clear"], ["/clearance"], ["/compact"], ["//clear"], [""], ["/"]])("%j is not", (text) => {
    expect(isClearCommand(text)).toBe(false);
  });

  // @covers FR-01.86
  it("an alias learned for clear counts", () => {
    expect(isClearCommand("/wipe", ["clear", "wipe"])).toBe(true);
    expect(isClearCommand("/wipe")).toBe(false);
  });
});

describe("the folder memory (E-6)", () => {
  // @covers FR-01.86
  it("the key is the cwd and the plugin folders, sorted", () => {
    expect(commandKey({ cwd: "/nonexistent-b", pluginDirs: ["/p/2", "/p/1"] })).toBe(commandKey({ cwd: "/nonexistent-b", pluginDirs: ["/p/1", "/p/2"] }));
    expect(commandKey({ cwd: "/nonexistent-b", pluginDirs: ["/p/1"] })).not.toBe(commandKey({ cwd: "/nonexistent-b", pluginDirs: [] }));
  });

  // @covers FR-01.86
  it("keeps the last list per folder, at most 50 folders, the oldest dropped first", () => {
    const m = new CommandMemory();
    const set = (n: string) => ({ commands: [{ name: n, description: "", argumentHint: "", kind: "skill" as const }], clearNames: ["clear"] });
    for (let i = 0; i < MAX_FOLDERS + 3; i++) m.remember(`k${i}`, set(`c${i}`));
    expect(m.recall("k0")).toBeUndefined();
    expect(m.recall("k2")).toBeUndefined();
    expect(m.recall("k3")?.commands[0]?.name).toBe("c3");
    m.remember("k3", set("again"));
    expect(m.recall("k3")?.commands[0]?.name).toBe("again");
  });
});

describe("commands that only work in the terminal are never offered (AC-5)", () => {
  const TERMINAL = ["color", "focus", "reload-plugins", "logout", "login", "exit", "doctor", "config", "rename"];

  // @covers FR-01.86
  it.each(TERMINAL)("%s reported as a built-in is dropped by the filter", (name) => {
    expect(names({ commands: [entry(name, { builtin: true }), entry("keep-me")] })).toEqual(["keep-me"]);
  });
});
