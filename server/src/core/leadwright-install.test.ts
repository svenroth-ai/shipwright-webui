import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { deployedLeadwright } from "./leadwright-install.js";

// @covers FR-01.73
it("uses only the versioned deployment receipt and refuses foreign runtime paths", async () => {
  const fixture = await realpath(await mkdtemp(path.join(tmpdir(), "organisation-install-")));
  try {
    const server = path.join(fixture, "server");
    const dist = path.join(server, "dist");
    const version = "a".repeat(40) + "-" + "b".repeat(40);
    const runtime = path.join(server, ".leadwright-runtime", version);
    const root = path.join(runtime, "leadwright");
    const checker = path.join(runtime, "shipwright-skill-check");
    const marker = path.join(dist, "leadwright-install.json");
    await Promise.all([dist, checker, path.join(root, "dist", "daemon")].map((dir) => mkdir(dir, { recursive: true })));
    await writeFile(path.join(root, "dist", "daemon", "index.js"), "// Synthetic daemon artefact");
    expect(deployedLeadwright(dist)).toBeUndefined();
    await writeFile(marker, JSON.stringify({ version: 1, available: true, runtime: "../outside" }));
    expect(deployedLeadwright(dist)).toBeUndefined();
    await writeFile(marker, JSON.stringify({ version: 1, available: true, runtime: version }));
    expect(deployedLeadwright(dist)).toEqual({ root, checker });
  } finally {
    const verified = await realpath(fixture);
    expect(path.relative(fixture, verified)).toBe("");
    expect(path.basename(verified)).toMatch(/^organisation-install-/);
    await rm(verified, { recursive: true, force: true });
  }
});
