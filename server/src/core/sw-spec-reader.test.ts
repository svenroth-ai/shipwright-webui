import { describe, expect, it, vi } from "vitest";

import type { SwDocuments } from "./sw-documents.js";
import { createSwSpecReader } from "./sw-spec-reader.js";

describe("the text of a 2.0 change", () => {
  // @covers FR-01.66
  it("keeps the last text while it is read again, and keeps a failure instead of starting anew each time", async () => {
    let clock = 0;
    const text = vi.fn<() => Promise<string>>().mockResolvedValueOnce("## Why").mockRejectedValue(new Error("The show command failed."));
    const reader = createSwSpecReader({ documents: { text } as unknown as SwDocuments, now: () => clock });
    const first = reader.read("/p", "one");
    expect(first.value).toBeNull();
    await first.done;
    expect(reader.read("/p", "one").value).toEqual({ body: "## Why" });
    clock += 60_000;
    const again = reader.read("/p", "one");
    expect(again.value).toEqual({ body: "## Why" });
    await again.done;
    expect(reader.read("/p", "one").value).toEqual({ body: "## Why", error: "The show command failed." });
    expect(text).toHaveBeenCalledTimes(2);
  });
});
