import { describe, expect, it } from "vitest";

import { chatStartOfSlash, chatStartOfTemplate } from "./action-start-text.js";
import type { SubstitutionContext } from "./actions-substitute.js";
import { buildCopyCommands } from "./launcher.js";
import { lastPositionalOfPosix } from "../external/launch/__tests__/posix-args.js";

const ctx = (over: Partial<SubstitutionContext["task"]> = {}, actionId = "new-iterate"): SubstitutionContext => ({
  project: { id: "p", path: "/c/work" },
  task: { uuid: "00000000-0000-4000-8000-000000000000", title: "T", phase: "", phase_label: "", ...over },
  pluginDirs: [],
  allowedPhaseIds: new Set(["plan"]),
  actionId,
});

const BUNDLED = "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} {task.initial_prompt}";
const PLAIN = "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs}{task.description?}";

// @covers FR-01.86
describe("chatStartOfTemplate: which templates the chat reproduces (E-4)", () => {
  it("the bundled prompt template is reproducible and carries the substituter's own text", () => {
    expect(chatStartOfTemplate(BUNDLED, ctx({ autonomy: "autonomous", description: "Fix\nit" }))).toEqual({ reproducible: true, text: "/shipwright-iterate --autonomous Fix it" });
  });

  it("the plain template carries the flattened description, or nothing when there is none", () => {
    expect(chatStartOfTemplate(PLAIN, ctx({ description: " a\n b " }, "new-plain"))).toEqual({ reproducible: true, text: "a b" });
    expect(chatStartOfTemplate(PLAIN, ctx({}, "new-plain"))).toEqual({ reproducible: true });
  });

  it("any other shape is not reproducible: literal flags, parameters or autonomy outside the prompt, a literal slash command, a missing piece", () => {
    const shapes = [
      `${BUNDLED.replace("{plugin.dirs}", "{plugin.dirs} --model haiku")}`,
      `${PLAIN}{task.parameters?}`,
      `${PLAIN}{task.autonomy_flag?}`,
      "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} '/shipwright-iterate'",
      "{cd.prefix}claude --session-id {task.uuid} {plugin.dirs} {task.initial_prompt}",
      "claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} {task.initial_prompt}",
    ];
    for (const t of shapes) expect(chatStartOfTemplate(t, ctx()).reproducible, t).toBe(false);
  });
});

// @covers FR-01.86
describe("chatStartOfSlash: a slash command given as the one positional (campaign, campaign step, master run, phase task)", () => {
  it("equals the positional of the command the launcher builds for it", () => {
    for (const slash of ["/shipwright-run", "/shipwright-iterate --campaign c-1 --autonomous", '/shipwright-iterate "/p/specs/s-1.md"', "/shipwright-build"]) {
      const cmd = buildCopyCommands({ sessionUuid: "00000000-0000-4000-8000-000000000000", cwd: "/c/work", slashCommand: slash, title: "T" });
      expect(chatStartOfSlash(slash).text).toBe(lastPositionalOfPosix(cmd.posix));
    }
  });
});
