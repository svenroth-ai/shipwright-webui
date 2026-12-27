import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { authoringDirectory, creatorTaskId, creatorWorkspace, creatorSummaryFile, CreatorWorkspaceTasks } from "./creator-workspace.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "creator-workspace-")));
  roots.push(root);
  const id = "01234567-2222-4333-8444-555555555555";
  const workspace = { id, directory: path.join(root, ".skill-creator", "workspaces", id), draft: "draft.json" as const };
  mkdirSync(workspace.directory, { recursive: true });
  return { root, workspace };
}

// @covers FR-01.84
it("binds exactly the canonical workspace, including a Windows UUID beginning with zero", () => {
  const { root, workspace } = fixture();
  expect(creatorWorkspace(workspace)).toEqual(workspace);
  expect(creatorWorkspace({ ...workspace, directory: workspace.directory + "\0" })).toBeNull();
  expect(creatorWorkspace({ ...workspace, id: "invalid" })).toBeNull();
  expect(creatorWorkspace({ ...workspace, draft: "../draft.json" })).toBeNull();
  expect(authoringDirectory(root, { ...workspace, directory: root })).toBeNull();
  expect(authoringDirectory(root, workspace)).toBe(workspace.directory);
  const tasks = new CreatorWorkspaceTasks(root);
  const task = tasks.bind(workspace);
  expect(task).toMatchObject({ taskId:creatorTaskId(workspace), sessionUuid:workspace.id, cwd:workspace.directory, runtime:"claude" });
  expect(tasks.get("ordinary-task")).toBeUndefined();
  tasks.forget("ordinary-task");
  expect(tasks.get(creatorTaskId(workspace))).toEqual(task);
  tasks.forget(creatorTaskId(workspace));
  expect(tasks.get(creatorTaskId(workspace))).toBeUndefined();
});

// @covers FR-01.84
it("refuses redirected directories and invalid, oversized or missing summary files", () => {
  const { root, workspace } = fixture();
  const file = path.join(workspace.directory, "summary.json");
  expect(creatorSummaryFile(workspace.directory)).toBeNull();
  writeFileSync(file, "{bad json");
  expect(creatorSummaryFile(workspace.directory)).toBeNull();
  writeFileSync(file, "x".repeat(32769));
  expect(creatorSummaryFile(workspace.directory)).toBeNull();
  writeFileSync(file, JSON.stringify({intent:"A synthetic example"}));
  expect(creatorSummaryFile(workspace.directory)).toEqual({intent:"A synthetic example"});
  const outside = path.join(root, "outside");
  mkdirSync(outside);
  rmSync(workspace.directory, { recursive:true, force:true });
  symlinkSync(outside, workspace.directory, "junction");
  expect(authoringDirectory(root,workspace)).toBeNull();
});
