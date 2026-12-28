import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { SkillCapabilities, SkillReview, SkillSources } from "./CreatorOverview";
import type { SkillDraft } from "../../../lib/skillCreatorApi";

const plan = {
  name: "reviewer", intent: "Review accessible interfaces.",
  capabilities: ["Check forms", "Check navigation"], instructions: "Retain visible labels. Make focus clear.",
  scenarios: ["A control has no label."], boundaries: ["Never publish."],
};
const draft: SkillDraft = {
  revision: 1, messages: [], ready: true, plan, audit: "Reviewed scope.",
  costUsd: 0.02, source: { assistantId: "planner", learnings: [1, 2, 3].map(line=>({line,hash:"a".repeat(16)})) },
  coverage: [
    {capability:1,lines:[1,1],treatment:"Retain visible labels.",unresolved:false},
    {capability:2,lines:[2],treatment:"Make focus clear.",unresolved:false},
    {capability:2,lines:[3],treatment:"Unresolved case",unresolved:true},
    {capability:1,lines:[4],treatment:"Retain visible labels.",unresolved:false},
    {capability:1,lines:[3],treatment:"Not in the current instructions.",unresolved:false},
  ],
};
const sources = (lines: number[]) => <p>{lines.join(",")}</p>;

// @covers FR-01.84
it("counts only distinct mapped and resolved selection entries with an actual treatment in the draft", () => {
  render(<><SkillCapabilities draft={draft} sources={sources} /><SkillSources draft={draft} count={3}>Selected evidence</SkillSources></>);
  expect(screen.getByText("2 of 3 mapped")).toBeVisible();
  const form = screen.getByText("Check forms").closest("details")!;
  expect(within(form).getByText("1 learning")).toBeVisible();
  fireEvent.click(within(form).getByText("Check forms"));
  expect(within(form).getByText("From 1 learning")).toBeVisible();
  expect(within(form).getByText("1")).toBeVisible();
  const nav = screen.getByText("Check navigation").closest("details")!;
  fireEvent.click(within(nav).getByText("Check navigation"));
  expect(within(nav).getByText("Unresolved:")).toBeVisible();
  expect(within(nav).getByText("3")).toBeVisible();
  expect(within(nav).getByText("From 1 learning")).toBeVisible();
});

// @covers FR-01.84
it("shows verified reviewed usage and real public sources, keeping each disclosure independently inspectable", () => {
  const confirmed = { ...draft, coverage:[{capability:1,lines:[1,2,3],treatment:"Retain visible labels.",unresolved:false}],
    research:{sources:[{title:"Public reference",url:"https://example.com/accessibility",finding:"A documented requirement."}]} };
  render(<><SkillSources draft={confirmed} count={3}><p>Three actual selected learnings.</p></SkillSources>
    <SkillReview draft={{...confirmed, before:"# Before", preview:"# After", dependencies:["reference.md"], reference:"briefs/references/style.md",referenceText:"Original text."}} /></>);
  expect(screen.getByText("3 of 3 used")).toBeVisible();
  expect(screen.getByText("1 source")).toBeVisible();
  fireEvent.click(screen.getByText("Public sources"));
  expect(screen.getByRole("link",{name:"Public reference"})).toHaveAttribute("href","https://example.com/accessibility");
  fireEvent.click(screen.getByText("Prompt review"));
  expect(screen.getByText("Reviewed scope.")).toBeVisible();
  fireEvent.click(screen.getByText("Capability changes"));
  expect(screen.getByText(/no unambiguous capability list/)).toBeVisible();
  fireEvent.click(screen.getByText("Skill instructions"));
  expect(screen.getByText(plan.instructions)).toBeVisible();
  fireEvent.click(screen.getByText("Preserved files"));
  expect(screen.getByText("reference.md")).toBeVisible();
});

// @covers FR-01.84
it("does not manufacture capabilities, evidence or review information for an empty draft", () => {
  const empty: SkillDraft = {revision:0,messages:[],ready:false,costUsd:null};
  const {container}=render(<><SkillSources draft={empty} count={0}>No evidence.</SkillSources><SkillCapabilities draft={empty} sources={sources} /><SkillReview draft={empty} /></>);
  expect(container).toBeEmptyDOMElement();
});


// @covers FR-01.84
it("shows all separately checked steps including retained ones, and preserves a legacy singular step", () => {
  const step = (name: string) => ({name,config:{limit:2},transform:{code:"(input, config) => input.slice(0, config.limit)",tests:[{input:"abcd",expected:"ab"},{input:"xyz",expected:"xy"}]}});
  const retained = step("retained-check");
  const fresh = step("new-check");
  const {rerender} = render(<SkillReview draft={{...draft,plan:{...plan,steps:[fresh]},steps:[retained,fresh]}} />);
  expect(screen.getByText("Automated step: retained-check")).toBeVisible();
  expect(screen.getByText("Automated step: new-check")).toBeVisible();
  fireEvent.click(screen.getByText("Automated step: retained-check"));
  const retainedRow = screen.getByText("Automated step: retained-check").closest("details")!;
  expect(within(retainedRow).getByText(/Expected: ab/)).toBeVisible();
  expect(within(retainedRow).getByText("View code")).toBeVisible();
  rerender(<SkillReview draft={{...draft,plan:{...plan,step:fresh}}} />);
  expect(screen.queryByText("Automated step: retained-check")).toBeNull();
  expect(screen.getByText("Automated step: new-check")).toBeVisible();
});

it("does not count deliberately unincorporated learning coverage as used",()=>{
  const confirmed={...draft,coverage:[{capability:1,lines:[1,2],treatment:"Retain visible labels.",unresolved:false,incorporated:true},{capability:2,lines:[3],treatment:"Make focus clear.",unresolved:false,incorporated:false}]};
  render(<><SkillCapabilities draft={confirmed} sources={sources}/><SkillSources draft={confirmed} count={3}>Evidence</SkillSources></>);
  expect(screen.getByText("2 of 3 incorporated")).toBeVisible();
  fireEvent.click(screen.getByText("Check navigation"));
  expect(screen.getByText("Not incorporated:")).toBeVisible();
});
