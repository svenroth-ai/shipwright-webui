import { fireEvent,render,screen,waitFor } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter,useLocation } from "react-router-dom";
import { afterEach,expect,it,vi } from "vitest";
import { CreatorTeamPlan,proposedTeam } from "./CreatorTeamPlan";
import { creatorTeamStatus,linkCreatorTeamRole,readCreatorSetup,saveCreatorSetup,type TeamPlan } from "../../../lib/skillCreatorApi";
vi.mock("../../../lib/skillCreatorApi",async original=>({...await original<Record<string,unknown>>(),creatorTeamStatus:vi.fn(),readCreatorSetup:vi.fn(),saveCreatorSetup:vi.fn(),linkCreatorTeamRole:vi.fn()}));
vi.mock("../../../hooks/useOrgChart",()=>({useOrgChart:()=>({data:{leads:{marketing:{name:"Marketing Lead",status:"active"},content:{name:"Content Creator",status:"active"}}}})}));
afterEach(()=>vi.resetAllMocks());
const draft="11111111-2222-4333-8444-555555555555";
const lead="22222222-2222-4333-8444-555555555555";
const writer="33333333-2222-4333-8444-555555555555";
const child="44444444-2222-4333-8444-555555555555";
const saved:TeamPlan={brief:"Synthetic team",roles:[{roleId:lead,label:"Marketing Lead",purpose:"Lead",approach:"reuse",assistantId:"marketing",needs:[]},{roleId:writer,label:"Content Creator",purpose:"Write",approach:"improve",assistantId:"content",childDraftId:child,needs:[lead]}],handoffs:[{from:lead,to:writer,brief:"Brief"}],openQuestions:[]};
const suggested:TeamPlan={...saved,roles:saved.roles.map(({childDraftId:_,...role})=>role)};
function Location(){return <output data-testid="location">{useLocation().pathname}{useLocation().search}</output>;}
function open(team:TeamPlan|undefined,suggestion?:TeamPlan){
  const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
  vi.mocked(readCreatorSetup).mockResolvedValue({draftId:draft,setupRevision:2,setup:{purpose:"organization",team}});
  vi.mocked(creatorTeamStatus).mockResolvedValue({teamStatus:{roles:[{roleId:lead,assistantId:"marketing",status:"active",stage:"watches",child:"unlinked"},{roleId:writer,assistantId:"content",status:"active",stage:"proposes",child:"reserved"}],handoffs:[{from:lead,to:writer,status:"watching"}]}});
  return render(<QueryClientProvider client={client}><MemoryRouter><CreatorTeamPlan draftId={draft} suggestion={suggestion} busy={false}/><Location/></MemoryRouter></QueryClientProvider>);
}
it("preserves stable role and child identity and rejects removal of linked roles",()=>{
  expect(proposedTeam(suggested,saved)).toEqual(saved);
  expect(proposedTeam({...suggested,roles:[suggested.roles[0]],handoffs:[]},saved)).toBeNull();
  expect(proposedTeam({...suggested,roles:[suggested.roles[0],{...suggested.roles[1],assistantId:"other"}]},saved)).toBeNull();
});
it("resumes an existing child without a second native reservation, showing real current stage",async()=>{
  open(saved);
  await screen.findByText(/Assistant exists · watches/);
  expect(screen.queryByText(/watches.*Role setup not started/)).not.toBeInTheDocument();
  expect(screen.getByText("Sender is in Watches")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Resume role setup"}));
  await waitFor(()=>expect(screen.getByTestId("location")).toHaveTextContent(`/org/assistants/content/creator/${child}?mode=improve`));
  expect(linkCreatorTeamRole).not.toHaveBeenCalled();
});
it("keeps suggested plans inert until explicitly saved",async()=>{
  open(undefined,suggested);
  const save=await screen.findByRole("button",{name:"Save team plan"});
  await waitFor(()=>expect(save).toBeEnabled());
  expect(saveCreatorSetup).not.toHaveBeenCalled();
  vi.mocked(saveCreatorSetup).mockResolvedValue({draftId:draft,setupRevision:3,setup:{purpose:"organization",team:suggested}});
  fireEvent.click(save);
  await waitFor(()=>expect(saveCreatorSetup).toHaveBeenCalledWith(draft,2,expect.objectContaining({purpose:"organization",team:expect.objectContaining({brief:suggested.brief})})));
});
