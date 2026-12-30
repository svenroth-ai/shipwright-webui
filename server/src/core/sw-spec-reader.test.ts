import { describe, expect, it, vi } from "vitest";

import { createSwDocuments } from "./sw-documents.js";
import { createSwSpecReader } from "./sw-spec-reader.js";

const CATALOGUE = JSON.stringify({
  schema_version: 1,
  documents: [{ id: "change:one", group: "changes", label: "one", date: "2026-12-01" }],
});
const ok = (stdout: string) => ({ code: 0, stdout, stderr: "", spawnError: undefined });
const failed = { code: 1, stdout: "", stderr: "The show command failed.", spawnError: undefined };

function setup(text: () => unknown) {
  let clock = 0;
  const spawn = vi.fn(async (_c: string, args: string[]) => (args.includes("--documents") ? ok(CATALOGUE) : text()));
  const documents = createSwDocuments({ spawn: spawn as never, hasEntry: () => true, now: () => clock });
  return { spawn, reader: createSwSpecReader({ documents }), pass: () => (clock += 61_000) };
}

describe("the text of a 2.0 change", () => {
  // @covers FR-01.66
  it("shows a changed text one refresh later, and says why it could not be read again", async () => {
    const answers = [ok("## Why"), ok("## Why now"), failed];
    const { reader, pass } = setup(() => answers.shift());
    const first = reader.read("/p", "one");
    expect(first.value).toBeNull();
    await first.done;
    expect(reader.read("/p", "one").value).toEqual({ body: "## Why" });
    pass();
    expect(reader.read("/p", "one").value).toEqual({ body: "## Why" });
    await new Promise((r) => setImmediate(r));
    expect(reader.read("/p", "one").value).toEqual({ body: "## Why now" });
    pass();
    reader.read("/p", "one");
    await new Promise((r) => setImmediate(r));
    expect(reader.read("/p", "one").value).toEqual({ body: "## Why now", error: "The show command failed." });
  });

  // @covers FR-01.66
  it("keeps a first failure for a minute instead of starting anew each time", async () => {
    const { reader, spawn } = setup(() => failed);
    await expect(reader.read("/p", "one").done).resolves.toEqual({ body: null, error: "The show command failed." });
    expect(reader.read("/p", "one").value).toEqual({ body: null, error: "The show command failed." });
    expect(spawn).toHaveBeenCalledTimes(2);
  });
});
