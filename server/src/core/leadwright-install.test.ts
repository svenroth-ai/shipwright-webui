import { link, mkdir, mkdtemp, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { deployedLeadwright } from "./leadwright-install.js";

const fsProbe = vi.hoisted(() => ({ alternate: "", reads: vi.fn() }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    lstatSync(file: string, options?: { bigint?: boolean }) {
      const name = fsProbe.alternate && path.basename(file) === "leadwright-install.json" ? fsProbe.alternate : file;
      return options?.bigint ? fs.lstatSync(name, { bigint: true }) : fs.lstatSync(name);
    },
    readSync(fd: number, buffer: Buffer, offset: number, length: number, position: number | null) {
      fsProbe.reads(fd);
      return fs.readSync(fd, buffer, offset, length, position);
    },
  };
});

// @covers FR-01.73
it("reads the versioned deployment receipt from the validated file and refuses a replaced or linked name", async () => {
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
    const valid = JSON.stringify({ version: 1, available: true, runtime: version });
    await writeFile(marker, valid.padEnd(2049));
    expect(deployedLeadwright(dist)).toBeUndefined();
    await writeFile(marker, valid);
    expect(deployedLeadwright(dist)).toEqual({ root, checker });

    const other = path.join(dist, "other-receipt.json");
    await writeFile(other, valid);
    fsProbe.alternate = other;
    fsProbe.reads.mockClear();
    expect(deployedLeadwright(dist)).toBeUndefined();
    expect(fsProbe.reads).not.toHaveBeenCalled();
    fsProbe.alternate = "";

    await unlink(marker);
    await link(other, marker);
    expect(deployedLeadwright(dist)).toBeUndefined();
  } finally {
    fsProbe.alternate = "";
    const verified = await realpath(fixture);
    expect(path.relative(fixture, verified)).toBe("");
    expect(path.basename(verified)).toMatch(/^organisation-install-/);
    await rm(verified, { recursive: true, force: true });
  }
});
