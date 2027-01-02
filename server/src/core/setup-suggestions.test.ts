import { describe, expect, it } from "vitest";
import { setupSuggestions } from "./setup-suggestions.js";
import { creatorSetup } from "../routes/org-creator-setup-contract.js";

describe("creator setup reminders", () => {
  const suggestion = {target:"schedule",text:"Review the schedule before enabling work."};
  it("projects selected reminders with the existing setup and permits an empty list", () => {
    expect(creatorSetup({name:"Editor",suggestions:[suggestion]})).toEqual({name:"Editor",suggestions:[suggestion]});
    expect(setupSuggestions([])).toEqual([]);
    expect(setupSuggestions(Array.from({length:12},()=>suggestion))).toHaveLength(12);
  });
  it.each([null,{},[null],[{target:"execute",text:"Run now"}],[{...suggestion,text:""}],[{...suggestion,text:"a\nb"}],[{...suggestion,text:"x".repeat(501)}],[{...suggestion,url:"https://example.test"}],Array.from({length:13},()=>suggestion)])("refuses invalid reminder data at both boundaries", value => {
    expect(setupSuggestions(value)).toBeUndefined();
    expect(creatorSetup({suggestions:value})).toBeNull();
  });
});
