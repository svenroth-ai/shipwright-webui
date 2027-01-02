import { fireEvent,render,screen,waitFor } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter,useLocation } from "react-router-dom";
import { afterEach,expect,it,vi } from "vitest";
import { CreatorAdminCard } from "./CreatorAdminCard";
import { decideCreatorAction,type OrganizationAction } from "../../../lib/skillCreatorApi";
vi.mock("../../../lib/skillCreatorApi",async original=>({...await original<Record<string,unknown>>(),decideCreatorAction:vi.fn()}));
afterEach(()=>vi.resetAllMocks());
const action:OrganizationAction={status:"pending",card:{id:"card-1",target:"Marketing Lead",action:"Change communication permissions",before:"raw",after:"raw",consequence:"One-way communication",presentation:{kind:"communication",before:{enabled:true,recipients:["video"]},after:{enabled:true,recipients:["video","content"]},names:{video:"Creator (video)",content:"Creator (content)"}}}};
function Location(){return <output data-testid="location">{useLocation().pathname}{useLocation().search}</output>;}
function open(value:OrganizationAction=action){
  const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
  render(<QueryClientProvider client={client}><MemoryRouter><CreatorAdminCard action={value} chatId="chat" draftId="draft" busy={false}/><Location/></MemoryRouter></QueryClientProvider>);
  return client;
}
it("shows only real human-readable changes and submits the exact card once",async()=>{
  const client=open();const invalidate=vi.spyOn(client,"invalidateQueries");
  expect(screen.getByText(/Creator \(content\)/)).toBeInTheDocument();
  expect(screen.getByText(/Creator \(video\)/)).toBeInTheDocument();
  expect(screen.queryByText(/Enabled → Enabled/)).not.toBeInTheDocument();
  expect(screen.queryByText("Removed")).not.toBeInTheDocument();
  expect(decideCreatorAction).not.toHaveBeenCalled();
  vi.mocked(decideCreatorAction).mockResolvedValue({status:"applied",message:"Change saved and verified."});
  fireEvent.click(screen.getByRole("button",{name:"Approve"}));
  await waitFor(()=>expect(decideCreatorAction).toHaveBeenCalledWith("chat","card-1","approve"));
  await waitFor(()=>expect(invalidate).toHaveBeenCalledWith({queryKey:["org"]}));
});
it("declines with an explicit card and never invalidates unrelated state on refusal",async()=>{
  const client=open();const invalidate=vi.spyOn(client,"invalidateQueries");
  vi.mocked(decideCreatorAction).mockResolvedValue({status:"declined",message:"Nothing changed."});
  fireEvent.click(screen.getByRole("button",{name:"Decline"}));
  await waitFor(()=>expect(decideCreatorAction).toHaveBeenCalledWith("chat","card-1","decline"));
  expect(invalidate).not.toHaveBeenCalled();
});

it("shows added, retained and removed scheduling rows with human local times",()=>{
  const observation={frequency:"daily" as const,times:["08:00"],timezone:"Europe/Zurich"};
  const old={frequency:"weekly" as const,times:["11:00"],timezone:"Europe/Zurich",weekdays:[4],brief:"Review"};
  const next={frequency:"weekly" as const,times:["07:00"],timezone:"Europe/Zurich",weekdays:[1],brief:"Plan"};
  open({status:"pending",card:{id:"schedule",target:"Lead",action:"Change schedules",before:"raw",after:"raw",consequence:"Watches stay inactive",presentation:{kind:"schedules",before:{observation:[observation],work:[old]},after:{observation:[observation],work:[next]}}}});
  expect(screen.getByText("Removed")).toBeVisible();expect(screen.getByText("Added")).toBeVisible();expect(screen.getByText("Retained")).toBeVisible();
  expect(screen.getByText(/07:00/)).toBeVisible();expect(screen.getByText(/11:00/)).toBeVisible();expect(screen.getByText(/08:00/)).toBeVisible();
});
it("presents the exact additions to shared documents and the before/after stage",()=>{
  open({status:"pending",card:{id:"doc",target:"Shared profile",action:"Add text",before:"Previous",after:"Previous\nNew guidance",consequence:"Shared guidance",presentation:{kind:"document",addition:"New guidance"}}});
  expect(screen.getByText("Text to add")).toBeVisible();expect(screen.getByText("Before and after")).toBeInTheDocument();

});
it("shows stage changes and navigates to the existing guarded skill or access editor",()=>{
  open({status:"navigation",assistantId:"marketing",message:"Review current skill."});
  fireEvent.click(screen.getByRole("button",{name:"Open whole-skill review"}));
  expect(screen.getByTestId("location")).toHaveTextContent(/\/org\/assistants\/marketing\/creator\/.+mode=maintenance/);
});
it("opens the requested access editor without performing a settings mutation",()=>{
  open({status:"navigation",assistantId:"marketing",section:"access",message:"Open access settings."});
  fireEvent.click(screen.getByRole("button",{name:"Open settings"}));
  expect(screen.getByTestId("location")).toHaveTextContent("/org/assistants/marketing?tab=settings&setting=files");
  expect(decideCreatorAction).not.toHaveBeenCalled();
});

it("renders complete readable before and after values for additional settings",()=>{
  const target="C:/Synthetic project/Long input folder requiring an explicit grant";
  open({status:"pending",card:{id:"roots",target:"Marketing Lead",action:"Add file access",before:"Reads: own folder",after:`Reads: own folder\nAdded: ${target}`,consequence:"The assistant can read this folder."}});
  expect(screen.getByText("Added")).toBeVisible();
  expect(screen.getByText("Unchanged")).toBeVisible();
  expect(screen.getAllByText("Reads: own folder")).toHaveLength(1);
  expect(screen.getByText(/Long input folder requiring an explicit grant/)).toHaveClass("whitespace-pre-wrap");
  expect(screen.getByRole("button",{name:"Approve"})).toBeEnabled();
});

it("keeps a long unchanged path accessible without hiding the exact removed path",()=>{
  const retained="C:/Synthetic/"+"long directory/".repeat(7)+"Existing";
  const removed="C:/Synthetic/References";
  open({status:"pending",card:{id:"remove",target:"Assistant",action:"Change read access",before:retained+"\n"+removed,after:retained,consequence:"Other folders stay unchanged."}});
  expect(screen.getByText("Removed")).toBeVisible();expect(screen.getByText(removed)).toBeVisible();
  const disclosure=screen.getByText("Unchanged (1)");expect(disclosure.closest("details")).not.toHaveAttribute("open");
  fireEvent.click(disclosure);expect(disclosure.closest("details")).toHaveAttribute("open");expect(screen.getByText(retained)).toBeInTheDocument();
});
