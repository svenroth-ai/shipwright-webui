import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MaintenanceReviewPanel } from "./MaintenanceReview";
import type { MaintenanceReview, MaintenanceState } from "../../../lib/skillCreatorApi";

const state: MaintenanceState = {
  digest: "a".repeat(64), incomplete:false,
  sources:[
    {id:"S1",kind:"skill",label:"SKILL.md line 4",excerpt:"Retain keyboard access."},
    {id:"H1",kind:"rejected",label:"Rejected decision",excerpt:"Remove all keyboard controls."},
  ],
};
const finding: MaintenanceReview["findings"][number] = {
  id:"F1",kind:"overlap",title:"Combine duplicate guidance",recommendation:"Keep keyboard access.",sources:["S1"],authority:["S1"],unresolved:false,
};
const review: MaintenanceReview = {reviewed:["S1","H1"],findings:[finding]};

it("requires explicit selection and shows cited sources, including after a changed review",()=>{
  const onSelect = vi.fn();
  const props = {state,review,busy:false,saved:false,onSelect};
  const {rerender} = render(<MaintenanceReviewPanel {...props}/>);
  expect(screen.getByRole("button",{name:"Use selected recommendations (0)"})).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox",{name:"Combine duplicate guidance"}));
  fireEvent.click(screen.getByRole("button",{name:"Use selected recommendations (1)"}));
  expect(onSelect).toHaveBeenCalledWith(review,["F1"]);
  fireEvent.click(screen.getByText("Sources (1)"));
  expect(screen.getByText("Retain keyboard access.")).toBeVisible();
  const chosen: MaintenanceState = {...state,choice:{token:"b".repeat(64),revision:2,review,selected:["F1"]}};
  rerender(<MaintenanceReviewPanel {...props} state={chosen}/>);
  expect(screen.getByText(/Your selected recommendations are saved/)).toBeVisible();
  rerender(<MaintenanceReviewPanel {...props} state={chosen} review={{...review,findings:[{...finding,title:"Review revised guidance"}]}}/>);
  expect(screen.queryByText(/Your selected recommendations are saved/)).toBeNull();
  expect(screen.getByRole("button",{name:"Use selected recommendations (0)"})).toBeDisabled();
  rerender(<MaintenanceReviewPanel {...props} state={{...chosen,stale:true}}/>);
  expect(screen.queryByText(/Your selected recommendations are saved/)).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("sources changed");
});

it("disables context-only and mismatched authority and permits a review without changes",()=>{
  const props = {state,busy:false,saved:false,onSelect:vi.fn()};
  const {rerender} = render(<MaintenanceReviewPanel {...props} review={{...review,findings:[{...finding,sources:["H1"],authority:["H1"]}]}}/>);
  expect(screen.getByRole("checkbox")).toBeDisabled();
  rerender(<MaintenanceReviewPanel {...props} review={{...review,findings:[{...finding,sources:["H1"],authority:["S1"]}]}}/>);
  expect(screen.getByRole("checkbox")).toBeDisabled();
  rerender(<MaintenanceReviewPanel {...props} review={{...review,findings:[]}}/>);
  expect(screen.getByText("No changes suggested. You can leave the review as it is.")).toBeVisible();
});

it("opens an empty review before Claude reports findings",()=>{
  render(<MaintenanceReviewPanel state={state} busy={false} saved={false} onSelect={vi.fn()}/>);
  expect(screen.getByText(/Ask Claude to review the skill/)).toBeVisible();
});

it("puts the explicitly chosen recommendation before the other findings in a prepared review",()=>{
  const other = {...finding,id:"F2",title:"Unresolved alternative",unresolved:true};
  const chosenReview = {...review,findings:[other,finding]};
  const chosen: MaintenanceState = {...state,choice:{token:"b".repeat(64),revision:2,review:chosenReview,selected:["F1"]}};
  render(<MaintenanceReviewPanel state={chosen} busy={false} saved={true} onSelect={vi.fn()}/>);
  expect(screen.getByText(finding.title)).toBeVisible();
  expect(screen.getByText(other.title)).not.toBeVisible();
  fireEvent.click(screen.getByText("Other findings (1)"));
  expect(screen.getByText(other.title)).toBeVisible();
});

it("keeps brief recommendations visible and preserves the full text of longer explanations", () => {
  const long = "Explain how to keep the original keyboard behavior when adjusting the interaction. ".repeat(4);
  const extended = {...finding, id: "F2", title: "Review interaction", recommendation: long};
  render(<MaintenanceReviewPanel state={state} review={{...review, findings: [finding, extended]}} busy={false} saved={false} onSelect={vi.fn()}/>);
  expect(screen.getByText(finding.recommendation)).toBeVisible();
  expect(screen.getByText(long.trim())).not.toBeVisible();
  fireEvent.click(screen.getByText("Recommendation and sources (1)"));
  expect(screen.getByText(long.trim())).toBeVisible();
});
