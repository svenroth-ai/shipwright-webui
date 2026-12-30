import { fireEvent,render,screen,within } from "@testing-library/react";
import { describe,expect,it } from "vitest";
import { ChatToolAccess } from "./ChatToolAccess";
import type { ChatItem,ChatMeta } from "../../types/chatWire";

const meta:ChatMeta={taskId:"synthetic",sessionId:"session",status:"idle",model:"sonnet",mode:"default",unknownLines:0};
const docs="mcp__claude_ai_Claude_Docs__read";
const target="https://claude.ai/artifacts/synthetic-id";
const user:ChatItem={kind:"user",id:"u1",text:`Review ${target}`,ts:0};
const failed:ChatItem={kind:"tool",id:"t1",name:docs,input:{},status:"error"};
const access:NonNullable<ChatMeta["toolAccess"]>={restricted:false,tools:["Read","mcp__fixture__sample"],services:[{name:"fixture",status:"needs-auth"}],skills:["fixture-skill"],plugins:["fixture-plugin"],last:{name:docs,outcome:"failed"},partial:true};

// @covers FR-01.86
describe("current process tool evidence",()=>{
  it("reports observed capabilities separately and clears evidence across socket or process replacement",()=>{
    const ui=render(<ChatToolAccess ready meta={{...meta,toolAccess:access}} items={[user,failed]}/>);
    fireEvent.click(screen.getByText("Tools"));
    expect(screen.getByRole("region",{name:"Service connections"})).toHaveTextContent("Sign-in required");
    expect(screen.getByRole("region",{name:"Service connections"})).toHaveTextContent("Last reported by Claude.");
    expect(screen.getByRole("region",{name:"Reported tools"})).toHaveTextContent("mcp__fixture__sample");
    expect(screen.getByRole("region",{name:"Reported skills"})).toHaveTextContent("fixture-skill");
    expect(screen.getByRole("region",{name:"Reported plugins"})).toHaveTextContent("fixture-plugin");
    expect(screen.getByRole("region",{name:"Last tool call"})).toHaveTextContent("Call failed");
    expect(screen.getByText("Discovery information is incomplete.")).toBeVisible();
    expect(screen.getByText(/Artifact access is unverified/)).toBeVisible();
    expect(screen.getByRole("link",{name:"Open in Claude"})).toHaveAttribute("href",target);
    expect(screen.getByRole("link",{name:"Open in Claude"})).toHaveAttribute("rel","noopener noreferrer");
    ui.rerender(<ChatToolAccess ready={false} meta={{...meta,toolAccess:access}} items={[user,failed]}/>);
    expect(screen.queryByRole("link",{name:"Open in Claude"})).toBeNull();
    expect(screen.queryByText("mcp__fixture__sample")).toBeNull();
    expect(screen.getByText("Not checked")).toBeVisible();
    ui.rerender(<ChatToolAccess ready meta={{...meta,status:"starting",toolAccess:access}} items={[user,failed]}/>);
    expect(screen.queryByText("mcp__fixture__sample")).toBeNull();
    ui.rerender(<ChatToolAccess ready meta={{...meta,toolAccess:{restricted:true}}} items={[]}/>);
    expect(screen.getByText("Discussion only")).toBeVisible();
    expect(screen.queryByText("mcp__fixture__sample")).toBeNull();
  });
  it.each(["artifact", "artifacts", "public/artifact", "public/artifacts"])("recognises %s links with the real Docs tool prefix", path => {
    const link = `https://claude.ai/${path}/synthetic-target`;
    render(<ChatToolAccess ready meta={{...meta,toolAccess:access}} items={[{...user,text:link},failed]}/>);
    expect(screen.getByRole("link",{name:"Open in Claude"})).toHaveAttribute("href",link);
  });
  it.each(["https://claude.ai.evil.test/artifact/a", "https://claude.ai@evil.test/artifacts/a", "https://evil.test@claude.ai/artifact/a", "https://claude.ai:8443/artifact/a", "https://claude.ai/artifact-lookalike/a"])("rejects unsafe or unrelated target %s", link => {
    render(<ChatToolAccess ready meta={{...meta,toolAccess:access}} items={[{...user,text:link},failed]}/>);
    expect(screen.queryByRole("link",{name:"Open in Claude"})).toBeNull();
  });
  it("never associates an older failure or untrusted URL with a new user turn",()=>{
    const ui=render(<ChatToolAccess ready meta={{...meta,toolAccess:access}} items={[failed,user]}/>);
    expect(screen.queryByRole("link",{name:"Open in Claude"})).toBeNull();
    const other:ChatItem={...user,text:"https://claude.ai.evil.test/artifacts/sample"};
    ui.rerender(<ChatToolAccess ready meta={{...meta,toolAccess:access}} items={[other,failed]}/>);
    expect(screen.queryByRole("link",{name:"Open in Claude"})).toBeNull();
    ui.rerender(<ChatToolAccess ready meta={{...meta,toolAccess:{...access,last:{name:docs,outcome:"succeeded"}}}} items={[user,failed]}/>);
    expect(screen.queryByRole("link",{name:"Open in Claude"})).toBeNull();
    expect(within(screen.getByTestId("chat-tool-access")).getByText("Details")).toBeVisible();
  });
});
