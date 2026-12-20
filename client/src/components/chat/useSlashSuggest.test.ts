/*
 * useSlashSuggest — the highlight of the command list (FR-01.86, unit 3b, E-13).
 */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ChatCommand } from "../../types/chatWire";
import { useSlashSuggest } from "./useSlashSuggest";

const cmd = (name: string, kind: ChatCommand["kind"] = "skill"): ChatCommand => ({ name, description: "", argumentHint: "", kind });
const ALL = [cmd("alpha"), cmd("beta"), cmd("compact", "builtin"), cmd("context", "builtin")];

describe("the highlighted entry", () => {
  // @covers FR-01.86
  it("returns to the first entry on every change of the text, also when the user comes back to an earlier text", () => {
    const { result, rerender } = renderHook(({ text }) => useSlashSuggest(text, ALL), { initialProps: { text: "/" } });
    act(() => result.current.move(1));
    expect(result.current.active).toBe(1);
    rerender({ text: "/c" });
    expect(result.current.active).toBe(0);
    rerender({ text: "/" }); // backspace: the old position must not come back
    expect(result.current.active).toBe(0);
    act(() => result.current.move(-1));
    expect(result.current.active).toBe(result.current.matches.length - 1); // and the arrows still move from the top
  });
});
