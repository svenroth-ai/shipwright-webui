import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { setup, view, renderPage, stubFetch, posts, overview } from "./AssistantPage.edit.fixtures";

vi.mock("../lib/orgApi",async importOriginal=>({...await importOriginal<typeof import("../lib/orgApi")>(),fetchOrgChart:vi.fn(),fetchLeadsRoster:vi.fn(),fetchLeadLearnings:vi.fn()}));
vi.mock("../lib/learningsApi",async importOriginal=>({...await importOriginal<typeof import("../lib/learningsApi")>(),fetchLearningList:vi.fn(),reconcileLearnings:vi.fn().mockResolvedValue({promoted:0,pending:0,tooLong:0})}));
vi.mock("../lib/assistantApi",async importOriginal=>({...await importOriginal<typeof import("../lib/assistantApi")>(),fetchAssistantPage:vi.fn(),fetchAssistantSkillText:vi.fn(),fetchAssistantControl:vi.fn(),fetchAssistantSkillOverview:vi.fn()}));

describe("assistant setup reminders",()=>{
  it("links to the real setting and dismisses only the explicitly selected reminder with the current revision",async()=>{
    const remaining={target:"context" as const,text:"Assign the product context."};
    setup(view({schedules:{observation:[],work:[]},setupSuggestions:[{target:"schedule",text:"Review the calendar."},remaining]}));
    const calls=stubFetch({"POST /api/org/leads/planner/settings/setup-suggestions":{status:200,body:{id:"planner",rev:5,changed:true}}});
    renderPage();
    const section=await screen.findByRole("region",{name:"Setup reminders"});
    expect(within(section).getByRole("link",{name:"Schedules"})).toHaveAttribute("href","/org/assistants/planner?tab=settings&setting=schedule");
    expect(within(section).getByText("Current: 0 observation · 0 work")).toBeVisible();
    expect(posts(calls)).toEqual([]);
    fireEvent.click(within(section).getAllByRole("button",{name:"Dismiss reminder"})[0]);
    await waitFor(()=>expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).toEqual({rev:4,change:{setupSuggestions:[remaining]}});
  });
});

it("keeps an assigned context reminder optional and tucked away without deleting it",async()=>{
  setup(view({setupSuggestions:[{target:"context",text:"Assign the product context."}]}));
  const calls=stubFetch({"POST /api/org/assistant-chats":{status:200,body:{conversations:[],contexts:[{contextId:"ctx",revision:1,name:"Product",brief:"Synthetic brief",assistantIds:["planner"],references:[]}]}}});
  renderPage();
  const section=await screen.findByRole("region",{name:"Setup reminders"});
  const summary=await within(section).findByText("Notes for configured settings (1)");
  expect(within(section).getByText("Assign the product context.")).not.toBeVisible();
  fireEvent.click(summary);
  expect(within(section).getByText("Assign the product context.")).toBeVisible();
  expect(within(section).getByText("Current: 1 assigned")).toBeVisible();
  expect(posts(calls)).toEqual([]);
});

it("keeps actual readiness issues ahead of optional notes without presenting the latter as an operating blocker",async()=>{
  setup(view({status:"inactive",budgetUsd:0,setupSuggestions:[{target:"communication",text:"Consider a different reporting style."}]}));
  stubFetch({});
  renderPage();
  const readiness=await screen.findByTestId("assistant-readiness");
  const issues=within(readiness).getByRole("region",{name:"Needs attention"});
  expect(within(issues).getByText("Inactive · starts are paused")).toBeVisible();
  expect(within(issues).getByText("Starts stopped by the configured budget")).toBeVisible();
  const notes=within(readiness).getByRole("region",{name:"Setup reminders"});
  expect(issues.compareDocumentPosition(notes)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(notes).getByText("Consider a different reporting style.")).toBeVisible();
  expect(within(notes).getByRole("link",{name:"Communication"})).toBeVisible();
  expect(within(readiness).queryByText("No outstanding readiness issues found")).toBeNull();
});

it("treats unavailable work and an unknown baseline truthfully",async()=>{
  setup(view({setupSuggestions:[{target:"skill",text:"Check the active skill."}]}));
  overview.mockResolvedValueOnce({skill:"content-planner",baseline:"unknown",intent:{purpose:"Plan.",capabilities:[],scenarios:[],nonGoals:[],source:"derived"},capabilitiesExcerpt:false});
  stubFetch({});
  renderPage();
  const readiness=await screen.findByTestId("assistant-readiness");
  const needs=await within(readiness).findByRole("region",{name:"Needs attention"});
  expect(await within(needs).findByText("Work and reviews unavailable")).toBeVisible();
  expect(within(readiness).queryByText("No outstanding readiness issues found")).toBeNull();
  const notes=within(readiness).getByRole("region",{name:"Setup reminders"});
  expect(await within(notes).findByText("Current: Skill baseline status unknown")).toBeVisible();
  expect(within(notes).queryByText(/Notes for configured settings/)).toBeNull();
});

it("does not show a green readiness result when the non-bundled skill baseline is unknown in an otherwise healthy configuration",async()=>{
  setup(view({stage:"watches",bundledObserver:false}));
  overview.mockResolvedValueOnce({skill:"content-planner",baseline:"unknown",intent:{purpose:"Plan.",capabilities:[],scenarios:[],nonGoals:[],source:"derived"},capabilitiesExcerpt:false});
  stubFetch({
    "GET /api/org/assistants/daemon":{status:200,body:{status:"running"}},
    "GET /api/org/leads/planner/observation-status":{status:200,body:{claude:null,codex:null}},
    "POST /api/org/assistant-chats":{status:200,body:{conversations:[],contexts:[]}},
  });
  renderPage();
  const readiness=await screen.findByTestId("assistant-readiness");
  const issues=await within(readiness).findByRole("region",{name:"Needs attention"});
  expect(await within(issues).findByText("Skill baseline status unknown")).toBeVisible();
  expect(within(issues).getAllByRole("link")).toHaveLength(1);
  expect(within(readiness).queryByText("No outstanding readiness issues found")).toBeNull();
});
