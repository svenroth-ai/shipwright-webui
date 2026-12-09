// @covers FR-01.64
import { describe, expect, it } from "vitest";
import { lateGroupsLast } from "./watcherPlacement";

describe("lateGroupsLast", () => {
  // @covers FR-01.64
  it("puts a group only a late watcher created after the groups the rows already showed", () => {
    const groups = [{ projectId: "new" }, { projectId: "a" }, { projectId: "b" }];
    expect(lateGroupsLast(groups, new Set(["a", "b"])).map((g) => g.projectId)).toEqual(["a", "b", "new"]);
  });
});
