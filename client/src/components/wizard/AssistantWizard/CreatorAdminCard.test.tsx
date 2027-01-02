import { fireEvent,render,screen,waitFor } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach,expect,it,vi } from "vitest";
import { CreatorAdminCard } from "./CreatorAdminCard";
import { decideCreatorAction,type OrganizationAction } from "../../../lib/skillCreatorApi";
vi.mock("../../../lib/skillCreatorApi",async original=>({...await original<Record<string,unknown>>(),decideCreatorAction:vi.fn()}));
afterEach(()=>vi.resetAllMocks());
const action:OrganizationAction={status:"pending",card:{id:"card-1",target:"Marketing Lead",action:"Change communication permissions",before:"raw",after:"raw",consequence:"One-way communication",presentation:{kind:"communication",before:{enabled:true,recipients:["video"]},after:{enabled:true,recipients:["video","content"]},names:{video:"Creator (video)",content:"Creator (content)"}}}};
function open(value:OrganizationAction=action){
  const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
  render(<QueryClientProvider client={client}><MemoryRouter><CreatorAdminCard action={value} chatId="chat" draftId="draft" busy={false}/></MemoryRouter></QueryClientProvider>);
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
