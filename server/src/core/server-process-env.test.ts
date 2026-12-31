import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("the server's own environment", () => {
  it("is prepared by the entry's first import, and keeps the variable", async () => {
    const entry = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
    expect(entry.slice(entry.search(/^import /m))).toMatch(/^import "\.\/core\/server-process-env\.js";/);
    await import("./server-process-env.js");
    expect(process.env.NoDefaultCurrentDirectoryInExePath).toBe("1");
  });
});
