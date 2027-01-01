import { describe, it, expect } from "vitest";
import { swActions } from "./sw-actions.js";
import type { ActionDefinition } from "./project-actions-loader.js";

const action = (id: string, label: string): ActionDefinition => ({ id, label, kind: "external_launch", command_template: "x" });

// @covers FR-01.01
describe("create actions of a 2.0 project", () => {
  it("renames New iterate, drops New task, disables New pipeline and leaves the plain ones", () => {
    const out = swActions([
      action("new-task", "New task"),
      action("new-pipeline", "New pipeline"),
      action("new-iterate", "New iterate"),
      action("new-plain", "Plain session"),
    ]);
    expect(out.map((a) => [a.id, a.label, a.offered, a.disabled])).toEqual([
      ["new-task", "New task", false, undefined],
      ["new-pipeline", "New pipeline", undefined, true],
      ["new-iterate", "New change", undefined, undefined],
      ["new-campaign", "New campaign", undefined, undefined],
      ["new-plain", "Plain session", undefined, undefined],
    ]);
  });

  it("offers New campaign only next to a change action, and as its own definition", () => {
    expect(swActions([action("new-plain", "Plain session")]).map((a) => a.id)).toEqual(["new-plain"]);
    const own = swActions([action("new-campaign", "Mine"), action("new-iterate", "New iterate")]);
    expect(own.map((a) => [a.id, a.label])).toEqual([["new-iterate", "New change"], ["new-campaign", "New campaign"]]);
  });

  it("keeps a label the operator chose", () => {
    expect(swActions([action("new-iterate", "Ship it")])[0].label).toBe("Ship it");
  });
});
