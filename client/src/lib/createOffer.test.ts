import { describe, it, expect } from "vitest";
import { offeredActions } from "./createOffer";
import { buildFixNowIntent } from "../components/triage/fixNowIntent";
import { modeHeading } from "../components/external/NewIssueModal/palette";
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

// @covers FR-01.01
describe("a 2.0 catalog elsewhere", () => {
  it("takes a security fix as a change when New task is not offered", () => {
    const item = { id: "t", source: "github", title: "x", detail: "y" } as never;
    const catalog = { actions: [action("new-task", { offered: false }), action("new-iterate")] } as never;
    const out = buildFixNowIntent(item, catalog, "p");
    expect(out.kind === "ok" && [out.intent.action.id, out.intent.initialPhaseId]).toEqual(["new-iterate", undefined]);
  });

  it("heads the dialog by the label", () => {
    expect(modeHeading("new-iterate", action("new-iterate", { label: "New change" }))).toBe("New Change");
    expect(modeHeading("new-iterate", action("new-iterate", { label: "New iterate" }))).toBe("New Iterate");
  });
});
