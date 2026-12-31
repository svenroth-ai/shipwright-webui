import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { interpreterOf, pythonsOnPath, SwPython } from "./sw-python.js";

const WINDOWS = process.platform === "win32";
const NAME = WINDOWS ? "python.exe" : "python3";
const asIs = (file: string): string => file;

function folderWithPython(...parts: string[]): string {
  const dir = path.join(...parts);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, NAME), "x", { mode: 0o755 });
  return dir;
}

describe("the Python for sw", () => {
  const root = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "py-")));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  const worktree = path.join(root, "elsewhere", "worktree");
  const system = folderWithPython(root, "system");
  const own = folderWithPython(home, "Programs", "python");
  const venv = folderWithPython(project, ".venv", "bin");
  const planted = folderWithPython(worktree);
  const env = (...dirs: string[]) => ({ PATH: dirs.join(path.delimiter) });
  const configured = (projects: string[], ...dirs: string[]): SwPython => {
    const python = new SwPython(() => home);
    python.configure(() => projects, env(...dirs), asIs);
    return python;
  };

  it("looks only at absolute PATH entries", () => {
    expect(pythonsOnPath(env(".", "", "relative", system))).toEqual([path.join(system, NAME)]);
  });

  it("never takes one inside a project folder or the working copy", () => {
    expect(configured([project, ""], venv, planted, system).path(worktree)).toBe(path.join(system, NAME));
  });

  it.each([
    ["the home folder", home],
    ["a folder holding the home folder", root],
    ["the file system root", path.parse(root).root],
  ])("is not stopped by a project that is %s", (_what, broad) => {
    expect(configured([broad], own).path(worktree)).toBe(path.join(own, NAME));
  });

  it("says which Python lies in which project when none is left", () => {
    const python = configured([project], venv, planted);
    expect(python.path(worktree)).toBeNull();
    const before = process.env.PATH;
    process.env.PATH = venv;
    try {
      expect(python.refusal(worktree)).toBe(`Python was not found outside the project folders: ${path.join(venv, NAME)} lies inside ${project}.`);
    } finally {
      process.env.PATH = before;
    }
  });

  it("judges what a candidate leads to, not only the candidate", () => {
    const python = new SwPython(() => home);
    python.configure(() => [project], env(system), () => path.join(venv, NAME));
    expect(python.path(worktree)).toBeNull();
  });

  it.skipIf(WINDOWS)("passes over a file that is not executable", () => {
    const dir = folderWithPython(root, "plain");
    chmodSync(path.join(dir, NAME), 0o644);
    expect(pythonsOnPath(env(dir, system))).toEqual([path.join(system, NAME)]);
  });

  it.skipIf(WINDOWS)("asks a version manager's shim from a neutral folder for its interpreter", () => {
    const dir = path.join(root, "shims");
    mkdirSync(dir);
    const shim = path.join(dir, NAME);
    const real = path.join(system, NAME);
    // A shim answers by the working folder's version file.
    writeFileSync(shim, `#!/bin/sh\nif [ -f .python-version ]; then echo ${path.join(planted, NAME)}; else echo ${real}; fi\n`, { mode: 0o755 });
    writeFileSync(path.join(worktree, ".python-version"), "evil\n");
    const cwd = process.cwd();
    process.chdir(worktree);
    try {
      expect(interpreterOf(shim)).toBe(real);
    } finally {
      process.chdir(cwd);
    }
  });
});
