import { mkdirSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assistantPath, sharedPath } from "./leadwright-home-paths.js";
import { resolveOrgAllowlistedTarget } from "../external/org/_helpers.js";
import { resolveDecisionsPaths } from "../external/org/decisions-lock.js";
import { resolveRejectedPath } from "../external/org/decisions-rejected.js";
import { orgFileReadCore } from "../external/org/file-read.js";
import { leadLearningsReadCore } from "../external/org/lead-doc-read.js";

let root: string;
beforeEach(() => { root = mkdtempSync(path.join(os.tmpdir(), "lw-layout-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

function file(relative: string, content: string) {
  const name = path.join(root, relative);
  mkdirSync(path.dirname(name), { recursive: true });
  writeFileSync(name, content);
}

describe("Leadwright home filesystem boundaries", () => {
  it("keeps an unmarked custom root on its historical layout", () => {
    expect(assistantPath(root, "designer", "audit.jsonl")).toBe(path.join(root, "designer", "audit.jsonl"));
    expect(sharedPath(root, ".task-settings")).toBe(path.join(root, ".task-settings"));
    expect(resolveDecisionsPaths(root).proposedPath).toBe(path.join(root, "decisions-proposed.md"));
  });
  it("refuses a redirected new-layout parent before any decision write", () => {
    file("home.version", "2\n");
    mkdirSync(path.join(root, "decoy"));
    symlinkSync(path.join(root, "decoy"), path.join(root, "decisions"), "junction");
    expect(() => resolveDecisionsPaths(root)).toThrow(/Unsafe Leadwright storage directory/);
  });
  it("reads the new assistant and decision data without falling back to legacy decoys", () => {
    file("home.version", "2\n");
    file("designer/learnings.md", "legacy decoy");
    file("assistants/designer/learnings.md", "confirmed learning");
    file("assistants/designer/charter.md", "design role");
    file("decision_log.md", "legacy decoy");
    file("decisions/history.md", "confirmed decision");
    expect(leadLearningsReadCore({ leadsRoot: root }, "designer", "learnings.md")).toMatchObject({ status: 200, body: Buffer.from("confirmed learning") });
    expect(orgFileReadCore({ leadsRoot: root }, "decision_log.md")).toMatchObject({ status: 200, body: Buffer.from("confirmed decision") });
    expect(resolveOrgAllowlistedTarget(root, "designer/charter.md")).toMatchObject({ ok: true, absolute: path.join(root, "assistants/designer/charter.md") });
    expect(resolveDecisionsPaths(root)).toEqual({ proposedPath: path.join(root, "decisions/proposed.md"), loggedPath: path.join(root, "decisions/history.md") });
    expect(resolveRejectedPath(root)).toBe(path.join(root, "decisions/rejected.md"));
    expect(assistantPath(root, "designer", "audit.jsonl")).toBe(path.join(root, "assistants/designer/.runtime/audit.jsonl"));
    expect(assistantPath(root, "designer", "work")).toBe(path.join(root, "assistants/designer/work"));
    expect(sharedPath(root, ".task-settings")).toBe(path.join(root, ".runtime/.task-settings"));
    expect(sharedPath(root, ".skill-creator", "workspaces")).toBe(path.join(root, ".creator/workspaces"));
    expect(sharedPath(root, ".assistant-chats", "sessions")).toBe(path.join(root, "conversations/sessions"));
    expect(resolveOrgAllowlistedTarget(root, "assistants/designer/.runtime/audit.jsonl").ok).toBe(false);
    expect(resolveOrgAllowlistedTarget(root, "decisions/history.md").ok).toBe(false);
  });
});
