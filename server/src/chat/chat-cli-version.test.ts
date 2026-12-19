/*
 * chat-cli-version.test.ts — the version probe is cached per binary build (FR-01.86, E-17).
 */
import { mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { parseClaudeVersion } from "../core/cli-compat.js";
import { cliVersionOf, resetCliVersionCache } from "./chat-cli-version.js";

describe("the version cache", () => {
  it("probes once per binary, and again when the same path changes mtime or size", () => { // @covers FR-01.86
    resetCliVersionCache();
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), "chat-ver-")), "claude.exe");
    writeFileSync(file, "a");
    let probes = 0;
    const probe = () => { probes++; return { raw: "2.1.353", parsed: parseClaudeVersion("2.1.353") } as never; };
    cliVersionOf(file, probe);
    cliVersionOf(file, probe);
    expect(probes).toBe(1);
    utimesSync(file, new Date(), new Date(Date.now() + 60_000));
    cliVersionOf(file, probe);
    expect(probes).toBe(2);
    writeFileSync(file, "longer content");
    cliVersionOf(file, probe);
    expect(probes).toBe(3);
    resetCliVersionCache();
  });
});
