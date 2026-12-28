import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { workView } from "../core/work-review-view.js";
import { sharedSkillView } from "../core/shared-skill-view.js";

function declarations(file: string, start: string, end?: string) {
  const raw = readFileSync(new URL(file, import.meta.url), "utf8");
  return raw.slice(raw.indexOf(start), end ? raw.indexOf(end) : raw.length).replace(/\s+/g, "");
}
// @covers FR-01.87
describe("work/review browser wire contract", () => {
  it("keeps client and server types in sync", () => {
    expect(
      declarations("../../../client/src/lib/workApi.ts", "export type WorkIntegrity", "export const workKey"),
    ).toBe(declarations("./org-work.ts", "export type WorkIntegrity"));
    expect(
      declarations(
        "../../../client/src/lib/sharedSkillApi.ts",
        "export interface SharedSkillRef",
        "export const sharedSkillKey",
      ),
    ).toBe(declarations("./org-shared-skills.ts", "export interface SharedSkillRef"));
  });
  it("rejects cycles, permits bounded partial trees and strips private reference fields", () => {
    const common = {
      owner: "planner",
      assignee: "writer",
      brief: "Create",
      status: "open",
      at: "2026-12-28T14:00:00Z",
      messages: 0,
      corrections: 0,
      attempts: 0,
    };
    expect(
      workView({
        assignments: [
          { ...common, id: "a", parent: "b" },
          { ...common, id: "b", parent: "a" },
        ],
        outputs: [],
        truncated: false,
      }),
    ).toBeNull();
    expect(
      workView({ assignments: [{ ...common, id: "a", parent: "missing" }], outputs: [], truncated: true }),
    ).not.toBeNull();
    const output = {
      id: "out",
      groupId: "out",
      versionNumber: 1,
      integrity: "current",
      reviews: [],
      blocked: [],
      output: {
        name: "Report",
        assistant: "planner",
        status: "proposed",
        at: common.at,
        ref: "private/path",
        version: { kind: "file", sha256: "a".repeat(64), bytes: 12 },
      },
    };
    const view = workView({ assignments: [], outputs: [output], truncated: false });
    expect(view?.outputs[0]?.output).not.toHaveProperty("ref");
    expect(view?.outputs[0]?.output.version).toEqual(output.output.version);
  });
  it("requires exact shared reference hashes and no duplicate names", () => {
    const item = { name: "guide", sha256: "a".repeat(64) };
    const available = {
      available: [item],
      assigned: [{ ...item, status: "changed" }],
      processOutline: ["Review the draft"],
      truncated: false,
    };
    expect(sharedSkillView(available)).toEqual(available);
    expect(sharedSkillView({ ...available, available: [item, item] })).toBeNull();
    expect(sharedSkillView({ ...available, assigned: [{ ...item, status: "unsupported" }] })).toBeNull();
  });
});
