import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi, afterEach } from "vitest";
import AssistantSkillCreatorPage from "./AssistantSkillCreatorPage";
import { CreatorDraftChooser } from "../components/wizard/AssistantWizard/CreatorDraftChooser";
import { LearningSkillButton } from "../components/org/assistant/LearningSkill";
import { listCreatorDrafts, skillDraft } from "../lib/skillCreatorApi";
import { fetchLearningList } from "../lib/learningsApi";
import { fetchAssistantPage } from "../lib/assistantApi";
import { fetchOrgFileText } from "../lib/orgApi";
import type { SkillDraft } from "../lib/skillCreatorApi";

const draftId="11111111-1111-4111-8111-111111111111";
const otherId="22222222-2222-4222-8222-222222222222";
const ref={line:1,hash:"a".repeat(16)};
const lesson={...ref,text:"- 2026-12-15 [importance=3 source=operator scope=lead]: Keep it readable. → decision_log.md ADR-0001 (learning.readable)",folded:true,valid:true};
const empty:SkillDraft={revision:0,messages:[],ready:false,costUsd:null};
const chart={data:{leads:{planner:{name:"Planner",skill:"briefs",status:"active"},writer:{name:"Writer",skill:"writer",status:"active"}}}};
vi.mock("../hooks/useOrgChart",()=>({useOrgChart:()=>chart}));
vi.mock("../lib/skillCreatorApi",async original=>({...await original<typeof import("../lib/skillCreatorApi")>(),listCreatorDrafts:vi.fn(),skillDraft:vi.fn()}));
vi.mock("../lib/learningsApi",async original=>({...await original<typeof import("../lib/learningsApi")>(),fetchLearningList:vi.fn()}));
vi.mock("../lib/assistantApi",async original=>({...await original<typeof import("../lib/assistantApi")>(),fetchAssistantPage:vi.fn()}));
vi.mock("../lib/orgApi",async original=>({...await original<typeof import("../lib/orgApi")>(),fetchOrgFileText:vi.fn()}));
vi.mock("../components/wizard/AssistantWizard/CreatorChat",()=>({CreatorChat:({draftId,base,learning}: {draftId?:string;base?:string;learning:{source:unknown}})=><output>{JSON.stringify({draftId,base,source:learning.source})}</output>}));

function renderAt(path:string,element:React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={[path]}>{element}</MemoryRouter></QueryClientProvider>);
}
function route(id:string, mode:string, assistant="planner") {
  return renderAt("/org/assistants/"+assistant+"/creator/"+id+"?mode="+mode,<Routes><Route path="/org/assistants/:assistantId/creator/:draftId" element={<AssistantSkillCreatorPage/>}/></Routes>);
}
function fixture() {
  vi.mocked(listCreatorDrafts).mockResolvedValue({sourceDrafts:true,drafts:[]});
  vi.mocked(fetchLearningList).mockResolvedValue({lines:[lesson],unfolded:0,listHash:"a".repeat(16),remind:false});
  vi.mocked(fetchAssistantPage).mockResolvedValue({id:"planner",name:"Planner",skill:"briefs",status:"active",rev:2} as never);
  vi.mocked(fetchOrgFileText).mockResolvedValue("" as never);
  vi.mocked(skillDraft).mockImplementation(async request=>request.action==="inspect"?{problems:[]}:empty as never);
}
afterEach(()=>vi.resetAllMocks());
describe("scoped skill creator entry",()=>{
  it("creates separate improvement and learning URLs and routes saved and legacy drafts by actual source",async()=>{
    vi.mocked(listCreatorDrafts).mockResolvedValue({sourceDrafts:true,drafts:[
      {draftId,revision:1,setupRevision:0,title:"Review draft",sourceAssistantId:"planner",learningCount:1},
      {draftId:null,revision:1,setupRevision:0,title:"Old draft",sourceAssistantId:"writer",learningCount:0},
      {draftId:otherId,revision:2,setupRevision:0,title:"Already in use",sourceAssistantId:"planner",learningCount:0,savedSkill:"briefs"},
    ]});
    renderAt("/chat",<CreatorDraftChooser compact/>);
    const disclosure=await screen.findByRole("button",{name:"Assistant Creator"});
    expect(screen.queryByRole("button",{name:"Choose an assistant"})).toBeNull();
    fireEvent.click(disclosure);
    expect(screen.getByRole("link",{name:/Review draft/})).toBeVisible();
    expect(screen.queryByRole("button",{name:"Choose an assistant"})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"New conversation"}));
    const chooser=await screen.findByRole("button",{name:"Choose an assistant"});
    fireEvent.click(chooser);
    fireEvent.click(await screen.findByRole("menuitemradio",{name:/Planner/i}));
    const improve=screen.getByRole("link",{name:"Improve a skill"}).getAttribute("href");
    const learn=screen.getByRole("link",{name:"Create from learnings"}).getAttribute("href");
    expect(improve).not.toEqual(learn?.replace("learnings","improve"));
    expect(improve).toMatch(/planner\/creator\/.+\?mode=improve$/);
    expect(screen.getByRole("link",{name:/Review draft/})).toHaveAttribute("href","/org/assistants/planner/creator/"+draftId+"?mode=learnings");
    expect(screen.getByRole("link",{name:/Old draft/})).toHaveAttribute("href","/org/assistants/writer/creator/legacy?mode=improve");
    expect(screen.queryByText(/Already in use/)).toBeNull();
  });
  it("shows the same owned draft from the assistant profile and gives fresh separate links",async()=>{
    fixture();
    vi.mocked(listCreatorDrafts).mockResolvedValue({sourceDrafts:true,drafts:[{draftId,revision:1,setupRevision:0,title:"Review draft",sourceAssistantId:"planner",learningCount:1},{draftId:otherId,revision:1,setupRevision:0,title:"Foreign",sourceAssistantId:"writer",learningCount:1}]});
    renderAt("/org/assistants/planner",<LearningSkillButton id="planner" skill="briefs" lines={[lesson]} disabled={false} onActivated={()=>undefined}/>);
    expect(await screen.findByRole("link",{name:/Review draft/})).toHaveAttribute("href","/org/assistants/planner/creator/"+draftId+"?mode=learnings");
    expect(screen.queryByText(/Foreign/)).toBeNull();
    expect(screen.getByRole("link",{name:"Improve current skill"}).getAttribute("href")).not.toEqual(screen.getByRole("link",{name:"Create a skill from learnings"}).getAttribute("href")?.replace("learnings","improve"));
  });
  it("uses selected source refs and new UUID for a fresh learning conversation",async()=>{
    fixture();route(draftId,"learnings");
    await screen.findByRole("heading",{name:"1 of 1 personal learnings selected"});
    fireEvent.click(screen.getByRole("button",{name:"Continue"}));
    await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent(draftId));
    expect(screen.getByRole("status")).toHaveTextContent(ref.hash);
    expect(skillDraft).toHaveBeenCalledWith({action:"read",draftId});
    expect(skillDraft).toHaveBeenCalledWith({action:"inspect",source:{assistantId:"planner",learnings:[ref]},draftId});
  });
  it("reopens owned exact selection with a saved base instead of trusting the URL mode",async()=>{
    fixture();vi.mocked(skillDraft).mockResolvedValue({...empty,revision:1,base:"/local/briefs",source:{assistantId:"planner",learnings:[ref]},messages:[{role:"user",text:"Resume"}]} as never);
    route(draftId,"learnings");
    await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("/local/briefs"));
    expect(screen.getByRole("status")).toHaveTextContent(draftId);
  });
  it("refuses a source-owned draft opened through another assistant's route",async()=>{
    fixture();vi.mocked(skillDraft).mockResolvedValue({...empty,revision:1,source:{assistantId:"writer",learnings:[ref]}} as never);
    route(draftId,"learnings");
    expect(await screen.findByRole("alert")).toHaveTextContent("does not belong");
    expect(screen.queryByRole("status")).toBeNull();
  });
});

it("refuses a setup-only draft and an older catalogue for a new scoped route",async()=>{
  fixture();
  vi.mocked(listCreatorDrafts).mockResolvedValue({sourceDrafts:true,drafts:[{draftId,revision:0,setupRevision:1,title:"Setup only"}]});
  const first=route(draftId,"learnings");
  expect(await screen.findByRole("alert")).toHaveTextContent("does not belong");
  first.unmount();
  vi.mocked(listCreatorDrafts).mockResolvedValue({drafts:[]});
  route(otherId,"improve");
  expect(await screen.findByRole("alert")).toHaveTextContent("does not belong");
});
