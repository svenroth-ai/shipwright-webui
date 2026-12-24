/*
 * chat-continue-history.test.ts — the continue message rebuilt from the session log is a user item with the marker (FR-01.86).
 */
import { describe, expect, it } from "vitest";

import { CONTINUE_TEXT, CONTINUE_TEXTS } from "./chat-continue-text.js";
import { mapHistory } from "./chat-history.js";

const line = (content: unknown) => ({ at: 0, value: { type: "user", message: { role: "user", content } } });

describe("the continue message in the earlier conversation", () => {
  it("carries the marker for every text ever used, as a string or a text block", () => { // @covers FR-01.86
    expect(CONTINUE_TEXTS).toContain(CONTINUE_TEXT);
    for (const text of CONTINUE_TEXTS) {
      expect(mapHistory([line(text)]).items[0]).toMatchObject({ kind: "user", continued: true });
      expect(mapHistory([line([{ type: "text", text }])]).items[0]).toMatchObject({ continued: true });
    }
  });

  it("leaves a message that only mentions it alone", () => { // @covers FR-01.86
    expect(mapHistory([line(`${CONTINUE_TEXT} and more`)]).items[0]).not.toHaveProperty("continued");
  });
});
