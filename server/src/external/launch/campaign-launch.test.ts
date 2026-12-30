/*
 * The launch of "New campaign": the action brings its own instruction (the task keeps only the
 * operator's words), a 2.0 project allows it like a plain session, a 1.0 project has no such action.
 */
import os from "node:os";
import { describe, expect, it } from "vitest";

import { CAMPAIGN_POINTER } from "../../core/sw-actions.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { applyActionSubstitutionBranch } from "./action-substitution-branch.js";
import { isPlainLaunch } from "./plain-launch.js";
import type { ParsedLaunchBody } from "./parse-body.js";
import { applyRuntimeChokepoint } from "./runtime-chokepoint.js";

const task = {
  taskId: "t1", sessionUuid: "00000000-0000-4000-8000-000000000001", title: "Exports", cwd: os.tmpdir(),
  pluginDirs: [], projectId: "p1", actionId: "new-campaign", runtime: "claude", description: "CSV and PDF",
} as unknown as ExternalTask;
const parsed = { actionId: "new-campaign", description: "CSV and PDF", resume: false, userParams: {} } as unknown as ParsedLaunchBody;
const project = (version: "1.0" | "2.0") => ({ id: "p1", name: "two", path: os.tmpdir(), settings: { shipwrightVersion: version } });
const branch = (version: "1.0" | "2.0") =>
  applyActionSubstitutionBranch({ task, parsed, effectivelyFreshStart: true, getProjectById: () => project(version) });

const PROMPT = `${CAMPAIGN_POINTER} Exports CSV and PDF`;

// @covers FR-01.01
describe("launching New campaign", () => {
  it("adds the pointer line at launch, for the terminal and the chat, and stores the typed text alone", () => {
    const out = branch("2.0");
    if (!out || "error" in out) throw new Error("not launched");
    expect(out.commands.posix).toContain("--name 'Campaign: Exports'");
    expect(out.commands.posix).toContain(PROMPT.replaceAll("'", "'\\''"));
    expect(out.start).toEqual({ reproducible: true, text: PROMPT });
    expect(out.taskUpdate.description).toBe("CSV and PDF");
  });

  it("is allowed as a 2.0 launch like a plain session", () => {
    expect(isPlainLaunch(parsed)).toBe(true);
    expect(isPlainLaunch({ ...parsed, actionId: "new-iterate" })).toBe(false);
  });

  it("is refused in a 1.0 project, which has no such action", () => {
    expect(branch("1.0")).toMatchObject({ status: 400, error: { error: "unknown_action_id" } });
  });

  it("has no character in the pointer that a shell reads as its own", () => {
    expect(CAMPAIGN_POINTER).not.toMatch(/["`$]/);
  });

  it("gives Codex the same instruction first, without the 1.0 session defaults", async () => {
    const out = await applyRuntimeChokepoint({
      task: { ...task, runtime: "codex" },
      parsed,
      project: project("2.0"),
      commands: { powershell: "", cmd: "", posix: "" },
      taskUpdate: {},
      codexIntegrationMode: "light",
      checkCodexCliAvailable: async () => true,
    } as unknown as Parameters<typeof applyRuntimeChokepoint>[0]);
    if ("error" in out) throw new Error("not launched");
    expect(out.commands.posix).toContain(`'${CAMPAIGN_POINTER}\n\nExports\n\nCSV and PDF'`);
    expect(out.commands.posix).not.toContain("review cascade");
  });
});
