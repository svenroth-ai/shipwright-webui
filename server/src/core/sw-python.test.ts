import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { pythonsOnPath, SwPython } from "./sw-python.js";

const NAME = process.platform === "win32" ? "python.exe" : "python3";

function folderWithPython(...parts: string[]): string {
  const dir = path.join(...parts);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, NAME), "x", { mode: 0o755 });
  return dir;
}

describe("the Python for sw", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "py-"));
  const project = path.join(root, "project");
  const worktree = path.join(root, "elsewhere", "worktree");
  const system = folderWithPython(root, "system");
  const venv = folderWithPython(project, ".venv", "bin");
  const planted = folderWithPython(worktree);
  const env = (...dirs: string[]) => ({ PATH: dirs.join(path.delimiter) });

  it("looks only at absolute PATH entries", () => {
    expect(pythonsOnPath(env(".", "", "relative", system))).toEqual([path.join(system, NAME)]);
  });

  it("never takes one inside a project folder or the working copy", () => {
    const python = new SwPython();
    python.configure(() => [project, ""], env(venv, planted, system));
    expect(python.path(worktree)).toBe(path.join(system, NAME));
  });

  it("is null when every one lies inside", () => {
    const python = new SwPython();
    python.configure(() => [project], env(venv, planted));
    expect(python.path(worktree)).toBeNull();
  });
});
