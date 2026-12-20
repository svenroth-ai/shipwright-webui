/*
 * slashSuggest — the matching of the command list (FR-01.86, unit 3b, AC-2, E-13).
 */
import { describe, expect, it } from "vitest";

import type { ChatCommand } from "../../types/chatWire";
import { matchCommands, pickedText, SLASH_OPEN_RE } from "./slashSuggest";

const cmd = (name: string, kind: ChatCommand["kind"] = "skill"): ChatCommand => ({ name, description: "", argumentHint: "", kind });
const ALL = [cmd("compact", "builtin"), cmd("context", "builtin"), cmd("my-context"), cmd("review"), cmd("Deploy"), cmd("plug:cmd")];
const names = (text: string): string[] => matchCommands(text, ALL).map((c) => c.name);

describe("when the list opens", () => {
  // @covers FR-01.86
  it.each([["/", true], ["/co", true], ["/plug:cmd", true], ["", false], ["co", false], [" /co", false], ["/co ", false], ["/co\nx", false], ["a /co", false]])("%j -> %s", (text, open) => {
    expect(SLASH_OPEN_RE.test(text)).toBe(open);
    expect(matchCommands(text, ALL).length > 0).toBe(open);
  });
});

describe("what matches and in which order", () => {
  // @covers FR-01.86
  it("a bare slash offers every command by name", () => {
    expect(names("/")).toEqual(["Deploy", "compact", "context", "my-context", "plug:cmd", "review"]);
  });

  // @covers FR-01.86
  it("names that start with the text come first, then names that contain it, each group by name", () => {
    expect(names("/con")).toEqual(["context", "my-context"]);
    expect(names("/c")).toEqual(["compact", "context", "my-context", "plug:cmd"]);
  });

  // @covers FR-01.86
  it("is case-insensitive on the name", () => {
    expect(names("/DEP")).toEqual(["Deploy"]);
    expect(names("/COMP")).toEqual(["compact"]);
  });

  // @covers FR-01.86
  it("is empty when nothing matches or there are no commands", () => {
    expect(names("/zzz")).toEqual([]);
    expect(matchCommands("/", [])).toEqual([]);
  });
});

describe("a pick", () => {
  // @covers FR-01.86
  it("is a slash, the name and one space", () => {
    expect(pickedText(cmd("compact"))).toBe("/compact ");
  });
});
