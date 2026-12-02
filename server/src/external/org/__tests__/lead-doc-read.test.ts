/*
 * lead-doc-read.test.ts — the raw learnings read is confined to the assistant's
 * own folder `<leadsRoot>/<id>/` and has no guessed default (assistant-sessions
 * WU 14C, from the WU B2 and WU 10 reviews). Every test uses its own temp folder.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { leadLearningsReadCore } from "../lead-doc-read.js";

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "lead-doc-read-"));
  mkdirSync(path.join(leadsRoot, "planner", "notes"), { recursive: true });
  mkdirSync(path.join(leadsRoot, "writer"), { recursive: true });
  writeFileSync(path.join(leadsRoot, "planner", "learnings.md"), "planner words", "utf8");
  writeFileSync(path.join(leadsRoot, "planner", "notes", "own.md"), "own notes", "utf8");
  writeFileSync(path.join(leadsRoot, "writer", "learnings.md"), "writer words", "utf8");
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

const read = (id: string | undefined, rel: string) => leadLearningsReadCore({ leadsRoot }, id, rel);

describe("leadLearningsReadCore — relative to <leadsRoot>/<id>/", () => {
  // @covers FR-01.71
  it("reads the file the assistant's own learnings_path names, below its own folder", () => {
    const own = read("planner", "notes/own.md");
    expect(own.status).toBe(200);
    expect(own.kind === "file" && own.body.toString()).toBe("own notes");
    const plain = read("planner", "learnings.md");
    expect(plain.kind === "file" && plain.body.toString()).toBe("planner words");
  });

  // @covers FR-01.71
  it("refuses a path that leaves the assistant's folder, even when it stays inside the leads folder (another assistant's file)", () => {
    for (const rel of ["../writer/learnings.md", "notes/../../writer/learnings.md"]) {
      const res = read("planner", rel);
      expect(res.status, rel).toBe(400);
      expect(res.kind === "json" && res.body.error, rel).toBe("path_traversal");
    }
  });

  // @covers FR-01.71
  it("refuses a link inside the assistant's folder that points at another assistant's file (403)", () => {
    try {
      symlinkSync(path.join(leadsRoot, "writer"), path.join(leadsRoot, "planner", "linked"), "junction");
    } catch {
      return; // no link permission on this host: nothing to prove
    }
    const res = read("planner", "linked/learnings.md");
    expect(res.status).toBe(403);
  });

  // @covers FR-01.71
  it("refuses an assistant folder that is itself a link to a place outside the leads folder (403)", () => {
    const outside = mkdtempSync(path.join(tmpdir(), "lead-doc-outside-"));
    try {
      writeFileSync(path.join(outside, "learnings.md"), "outside words", "utf8");
      try {
        symlinkSync(outside, path.join(leadsRoot, "escaped"), "junction");
      } catch {
        return; // no link permission on this host: nothing to prove
      }
      const res = read("escaped", "learnings.md");
      expect(res.status).toBe(403);
      expect(res.kind === "json" && res.body.error).toBe("symlink_forbidden");
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  // @covers FR-01.71
  it("answers 404 for a file that is not there and does not fall back to a guessed learnings.md", () => {
    const res = read("planner", "notes/missing.md");
    expect(res.status).toBe(404);
    // The assistant has learnings.md next to it, but its own path names another file: that is what is read.
    expect(res.kind === "json" && res.body.error).toBe("not_found");
  });

  // @covers FR-01.71
  it("keeps Leadwright's own rule: only a .md file, relative, for a well-formed id", () => {
    expect(read("planner", "notes/own.txt").status).toBe(400);
    expect(read("planner", "C:x.md").status).toBe(400);
    expect(read("planner", "/etc/own.md").status).toBe(400);
    expect(read("Bad Id", "learnings.md").status).toBe(400);
    expect(read(undefined, "learnings.md").status).toBe(400);
  });
});
