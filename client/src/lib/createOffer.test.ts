import { describe, it, expect } from "vitest";
import { offeredActions } from "./createOffer";
import type { ActionDefinition } from "./externalApi";

const action = (id: string, extra: Partial<ActionDefinition> = {}) =>
  ({ id, label: id, kind: "external_launch", ...extra }) as ActionDefinition;

// @covers FR-01.01
describe("offeredActions", () => {
  it("leaves a list without marks as it is", () => {
    const list = [action("new-task"), action("new-pipeline"), action("new-iterate")];
    expect(offeredActions(list)).toEqual(list);
  });

  it("drops what is not offered and puts what cannot be chosen last", () => {
    const list = [action("new-task", { offered: false }), action("new-pipeline", { disabled: true }), action("new-iterate")];
    expect(offeredActions(list).map((a) => a.id)).toEqual(["new-iterate", "new-pipeline"]);
  });
});
