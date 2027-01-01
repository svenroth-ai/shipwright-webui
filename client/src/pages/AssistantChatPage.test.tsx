import { changeMenuOrInput } from "../test/changeMenuOrInput";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import AssistantChatPage from "./AssistantChatPage";
import { listAssistantChats, readAssistantChat, readAssistantChatOptions, type AssistantChatSummary } from "../lib/assistantChatApi";

vi.mock("../hooks/useShowOrg",()=>({useShowOrg:()=>true}));
vi.mock("../hooks/useOrgChart",()=>({useOrgChart:()=>({data:{leads:{ux:{name:"UX Designer",stage:"watches",status:"active"},po:{name:"Product Owner",stage:"acts",status:"active"}}}})}));
vi.mock("../components/chat/ChatPane",()=>({ChatPane:()=> <div data-testid="native-chat"/>}));
vi.mock("../components/wizard/AssistantWizard/CreatorDraftChooser",()=>({CreatorDraftChooser:()=> <button>Assistant Creator</button>}));
vi.mock("./AssistantChatWork",()=>({ContextEditor:()=>null,ConversationWork:()=>null,ConversationWorkUpdates:()=>null}));
vi.mock("../lib/assistantChatApi",async original=>({
  ...await original<typeof import("../lib/assistantChatApi")>(), listAssistantChats:vi.fn(),readAssistantChat:vi.fn(),readAssistantChatOptions:vi.fn(),
}));
const conversation=(conversationId:string, assistantId:string, title:string):AssistantChatSummary=>({conversationId,assistantId,title,archived:false,updatedAt:"2026-12-01T00:00:00Z",status:"idle",revision:1});
const a=conversation("ux-first","ux","Review layout"), b=conversation("ux-second","ux","Review forms"), c=conversation("po-first","po","Roadmap");
function Path() { return <output data-testid="path">{useLocation().pathname}</output>; }
function show(path="/chat") {
  const qc=new QueryClient({defaultOptions:{queries:{retry:false}}});
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}><Path/><Routes><Route path="/chat" element={<AssistantChatPage/>}/><Route path="/chat/:conversationId" element={<AssistantChatPage/>}/></Routes></MemoryRouter></QueryClientProvider>);
}
describe("Assistant chat hierarchy",()=>{
  beforeEach(()=>{
    vi.mocked(listAssistantChats).mockResolvedValue({conversations:[a,b,c],contexts:[]});
    vi.mocked(readAssistantChatOptions).mockResolvedValue(null);
    vi.mocked(readAssistantChat).mockImplementation(async id=>({conversation:[a,b,c].find(item=>item.conversationId===id) ?? a,turns:[],contextHistory:[],stale:false,work:[],targets:[]}));
  });
  it("opens, clears and closes phone search while restoring focus", async () => {
    show();
    await screen.findByText("Review layout");
    const toggle = document.querySelector<HTMLButtonElement>(".assistant-chat-search-toggle")!;
    // jsdom cannot evaluate the phone media query.
    toggle.style.display = "grid";
    expect(toggle).toHaveAccessibleName("Search chats");
    const input = screen.getByRole("textbox", { name: "Search chats" });
    // jsdom has no layout; model the visible phone control's offset parent.
    Object.defineProperty(toggle, "offsetParent", { value: document.body });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(input).toHaveFocus();
    changeMenuOrInput(input, { target: { value: "layout" } });
    await waitFor(() => expect(listAssistantChats).toHaveBeenLastCalledWith("layout", false));
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
    fireEvent.click(toggle);
    changeMenuOrInput(input, { target: { value: "forms" } });
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));
    expect(input).toHaveValue("");
    expect(toggle).toHaveFocus();
  });

  it("clears the desktop filter without moving focus to the hidden phone control", async () => {
    show();
    await screen.findByText("Review layout");
    const input = screen.getByRole("textbox", { name: "Search chats" });
    input.focus();
    changeMenuOrInput(input, { target: { value: "layout" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
  });
  // @covers FR-01.88
  it("expands the assistant without starting a new conversation and opens an existing topic",async()=>{
    show();
    await screen.findByText("Review layout");fireEvent.click(screen.getByRole("radio",{name:"Assistants"}));
    const group=screen.getByRole("button",{name:/UX Designer/});expect(group).toHaveAttribute("aria-expanded","false");
    fireEvent.click(group);
    expect(group).toHaveAttribute("aria-expanded","true");
    expect(screen.getByTestId("path")).toHaveTextContent("/chat");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button",{name:"New conversation"})).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Review forms"}));
    await waitFor(()=>expect(screen.getByTestId("path")).toHaveTextContent("/chat/ux-second"));
    expect(await screen.findByRole("link",{name:"Open UX Designer profile"})).toHaveAttribute("href","/org/assistants/ux");
  });
  // @covers FR-01.88
  it("offers explicit new conversation for an assistant without history",async()=>{
    vi.mocked(listAssistantChats).mockResolvedValue({conversations:[c],contexts:[]});
    show("/chat?assistant=ux");
    await waitFor(()=>expect(screen.getByRole("button",{name:/UX Designer/})).toHaveAttribute("aria-expanded","true"));
    expect(screen.getByTestId("path")).toHaveTextContent("/chat");
    expect(screen.queryByTestId("native-chat")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"New conversation"}));
    const dialog=await screen.findByRole("dialog",{name:"New chat"});
    expect(within(dialog).getByLabelText("Assistant")).toHaveValue("ux");
  });
});
