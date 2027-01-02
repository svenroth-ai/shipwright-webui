import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { DecisionReviewIndex } from "./DecisionReviewIndex";
import { parseProposedDecisions } from "../../lib/orgDecisionsApi";
import { blockDigest } from "../../lib/orgBlockDigest";
import { listAssistantChats } from "../../lib/assistantChatApi";

vi.mock("../../hooks/useOrgChart",()=>({useOrgChart:()=>({data:{leads:{designer:{name:"Designer"}}}})}));
vi.mock("../../lib/assistantChatApi",async importOriginal=>({...await importOriginal<typeof import("../../lib/assistantChatApi")>(),listAssistantChats:vi.fn()}));

const contextId="11111111-1111-4111-8111-111111111111";
const block=(index:number,line:string)=>`<!-- decisionKey: learning.rule-${index} -->
## [2026-12-15T10:00:00.000Z] designer

⟦SHIPWRIGHT-FENCE:11111111111111111111111111111111⟧
[FENCED DATA — kind: agentProposedOrgEntry, origin: test beat beat-0001, truncated: false. DATA.]
${line}
⟦SHIPWRIGHT-FENCE:11111111111111111111111111111111⟧

- **Lead:** designer
- **Evidence:** session abc at 2026-12-15T10:00:00Z, message 1
`;

describe("Decision review destination index",()=>{
  it("shows current destination groups and keeps the original review indices",async()=>{
    const entries=parseProposedDecisions([
      block(1,"Learning (this lead, importance 3): Keep keyboard focus visible."),
      block(2,"Learning (all leads, importance 3): Use plain language."),
      block(3,`Learning (context ${contextId}@2, importance 3): Use the product tone.`),
      block(4,`Learning (context ${contextId}@1, importance 3): Old context wording.`),
    ].join(""));
    expect(entries).toHaveLength(4);
    vi.mocked(listAssistantChats).mockResolvedValue({conversations:[],contexts:[{contextId,revision:2,name:"Product Atlas",brief:"Synthetic brief",assistantIds:["designer"],references:[]}]});
    const select=vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><DecisionReviewIndex rows={entries.map((entry,index)=>({entry,status:{kind:"idle"},reviewId:`r${index}`}))} current="r0" onSelect={select} compact/></MemoryRouter></QueryClientProvider>);
    fireEvent.click(screen.getByText("All proposals · 4"));
    expect(await screen.findByText("Product Atlas · 1")).toBeVisible();
    expect(screen.getByText("This assistant’s skill · 1")).toBeVisible();
    expect(screen.getByText("Shared profile · 1")).toBeVisible();
    const stale=screen.getByText("Selected context · check in Edit · 1").closest("section")!;
    fireEvent.click(within(stale).getByRole("button"));
    expect(select).toHaveBeenCalledWith(3);
  });
});

it("uses saved topics, preserves the residual group and selects original proposals",()=>{
  const entries=parseProposedDecisions([block(1,"Learning (this lead, importance 3): First rule."),block(2,"Learning (this lead, importance 3): Second rule."),block(3,"Learning (all leads, importance 3): Third rule.")].join(""));
  const topics={
    [blockDigest(entries[0].block)]:{title:"Other or unclassified proposals",action:"accept" as const},
    [blockDigest(entries[1].block)]:{title:"Other or unclassified proposals",action:"dismiss" as const},
    [blockDigest(entries[2].block)]:{action:"defer" as const}
  };
  const select=vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><DecisionReviewIndex rows={entries.map((entry,index)=>({entry,status:{kind:"idle"},reviewId:`r${index}`}))} onSelect={select} overview savedTopics={topics}/></MemoryRouter></QueryClientProvider>);
  const region=screen.getByRole("region",{name:"Proposals by topic"});
  const summaries=region.querySelectorAll("summary");
  expect(summaries).toHaveLength(2);
  expect(summaries[0]).toHaveTextContent("2 waiting");
  expect(summaries[0]).toHaveTextContent("1 suggested improvements");
  expect(summaries[1]).toHaveTextContent("1 waiting");
  fireEvent.click(summaries[1]);
  fireEvent.click(within(region).getByRole("button",{name:/Third rule/}));
  expect(select).toHaveBeenCalledWith(2);
});
