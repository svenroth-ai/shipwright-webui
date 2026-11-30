/*
 * file-write-resolved-freeze.test.ts — the file route freezes a charter by
 * its RESOLVED target, not only by the raw path string (assistant-sessions
 * WU B2, 3f-bis code review). The raw matcher is switched off here, so only
 * the resolved-target check can produce the 409.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../legacy-write-freeze.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../legacy-write-freeze.js")>();
  return { ...real, isFrozenLegacyTarget: () => false };
});

import { fileFingerprint } from "../../file/_helpers.js";
import { orgFileWriteCore } from "../file-write.js";

describe("orgFileWriteCore, resolved-target freeze", () => {
  let leadsRoot: string;
  beforeEach(() => {
    leadsRoot = mkdtempSync(path.join(tmpdir(), "b2-resolved-freeze-"));
  });
  afterEach(() => rmSync(leadsRoot, { recursive: true, force: true }));

  // @covers FR-01.70
  it.each(["acme-lead/charter.md", "acme-lead/charter.md/", "acme-lead/x/../charter.md"])(
    "%s resolves to a charter and answers 409 without writing, even when the raw matcher misses it",
    async (relpath) => {
      mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
      const target = path.join(leadsRoot, "acme-lead", "charter.md");
      writeFileSync(target, "# charter\n", "utf8");
      const ifMatch = `"${fileFingerprint(readFileSync(target))}"`;
      const res = await orgFileWriteCore({ leadsRoot }, { relpath, contentLengthHeader: undefined, body: "# hijacked\n", ifMatch });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "moved_to_leadwright_json", message: "moved to leadwright.json" });
      expect(readFileSync(target, "utf8")).toBe("# charter\n");
    },
  );
});
