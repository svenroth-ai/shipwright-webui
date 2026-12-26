import { expect, it } from "vitest";
import { compareCapabilities } from "./capabilityComparison";

// @covers FR-01.84
it("compares generated capability wording exactly without inferring a semantic removal", () => {
  const before = "# Report skill\n\n## Capabilities\n\n- Review decisions\n- Include all actions\n\n## Instructions\nDo the work.";
  expect(compareCapabilities(before,["Review decisions","Include agreed actions"])).toEqual({ unchanged:["Review decisions"], newOrRephrased:["Include agreed actions"], previousWording:["Include all actions"] });
  expect(compareCapabilities(before.replaceAll("\n","\r\n"),["Include all actions","Review decisions"])).toEqual({ unchanged:["Include all actions","Review decisions"],newOrRephrased:[],previousWording:[] });
});

// @covers FR-01.84
it("does not interpret a missing, fenced, ambiguous or repeated capability section", () => {
  for(const original of ["# Overview\n- Review decisions", "<!-- Original note\n## Capabilities\n- Review decisions\n-->", "```md\n## Capabilities\n- Review decisions\n```", "## Capabilities\n- Review decisions\n  and explain them", "## Capabilities\n- Review decisions\n## Capabilities\n- Another", "## Capabilities\n- Review decisions\n- Review decisions"]) expect(compareCapabilities(original,["Review decisions"])).toBeNull();
});
