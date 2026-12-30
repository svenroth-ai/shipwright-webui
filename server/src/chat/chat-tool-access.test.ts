import { describe, expect, it, vi } from "vitest";
import { ChatSession } from "./chat-session.js";
import { parseCliLine } from "./chat-protocol.js";

const init = { type: "system", subtype: "init", session_id: "test", model: "sonnet", permissionMode: "default" };
function setup() {
  const session = new ChatSession("isolated");
  const write = vi.fn<(line: string) => void>();
  session.bindTools(false, write);
  const feed = (data: object) => session.feed(parseCliLine(JSON.stringify(data)));
  const call = (id: string, name: string) => feed({ type: "assistant", message: {
    id: "msg" + id, content: [{ type: "tool_use", id, name, input: { secret: "private" } }],
  } });
  const result = (id: string, error = false) => feed({ type: "user", message: { content: [
    { type: "tool_result", tool_use_id: id, is_error: error, content: [{ type: "tool_reference", tool_name: "Artifact" }] },
  ] } });
  const read = () => session.meta().toolAccess;
  return { session, write, read, feed, call, result };
}

describe("per-process tool evidence", () => {
  it("filters private fields and bounds distinct names without interpreting unrecognized statuses", () => {
    const { read, feed } = setup();
    expect(read()).toBeUndefined();
    feed({ ...init, tools: ["Read", "Read", "/private", "https://private", ...Array.from({length:200}, (_,i)=>"tool"+i)],
      plugins: [{name:"demo",path:"private"}], skills: ["one", "one", "two"],
      mcp_servers: [{name:"test",status:"future",error:"private",config:{url:"private"}}, {name:"locked", status:"needs-auth"}] });
    expect(read()?.tools).toHaveLength(128);
    expect(read()).toMatchObject({ restricted:false, partial:true, plugins:["demo"], skills:["one","two"],
      services:[{name:"test",status:"unknown"},{name:"locked",status:"needs-auth"}] });
    expect(JSON.stringify(read())).not.toContain("private");
  });

  it("separates delayed services from actual calls, ignores unrelated and stale replies", () => {
    const { session, read, write, feed } = setup();
    const incoming = { ...init, mcp_servers: [{name:"fixture",status:"pending"}] };
    feed(incoming);
    const ask = () => JSON.parse(write.mock.calls.at(-1)![0]);
    expect(ask().request.subtype).toBe("mcp_status");
    const answer = (id: string) => feed({ type:"control_response", response:{subtype:"success",request_id:id,
      response:{mcpServers:[{name:"fixture",status:"connected",config:{token:"private"}}]} } });
    const old = ask().request_id;
    answer("other");
    expect(read()?.services?.[0].status).toBe("pending");
    session.tools.reset();
    expect(read()).toBeUndefined();
    session.bindTools(false,write);
    feed(incoming);
    answer(old);
    expect(read()?.services?.[0].status).toBe("pending");
    answer(ask().request_id);
    expect(read()).toEqual({restricted:false,services:[{name:"fixture",status:"connected"}]});
    feed({type:"result",subtype:"success"});
    const seq=session.currentSeq;
    answer(ask().request_id);
    expect(session.currentSeq).toBe(seq);
  });

  it("correlates concurrent calls and trusts references only from successful ToolSearch", () => {
    const { read, feed, call, result, session }=setup();
    feed(init);
    call("a","mcp__claude-docs__read");
    call("b","Read");
    result("a",true);
    expect(read()?.last).toEqual({name:"mcp__claude-docs__read",outcome:"failed"});
    result("b");
    expect(read()?.last).toEqual({name:"Read",outcome:"succeeded"});
    expect(read()?.tools).not.toContain("Artifact");
    call("c","ToolSearch");
    result("c");
    expect(read()?.tools).toContain("Artifact");
    expect(read()?.last?.name).toBe("ToolSearch");
    const snapshot = session.snapshot();
    expect(snapshot).toMatchObject({meta:{toolAccess:read()}});
    call("late","Write");
    session.end("process_ended");
    feed({ ...init, tools:["Write"] });
    result("late");
    expect(read()).toBeUndefined();
    session.revive();
    session.bindTools(false,()=>{});
    feed(init);
    result("late");
    expect(read()).toEqual({restricted:false});
  });

  it("keeps explicit denial, never carries it into another session or grants restricted turns tools", () => {
    const { session, feed, call, read, result }=setup();
    feed(init);
    call("a","Write");
    feed({type:"control_request",request_id:"r",request:{subtype:"can_use_tool",tool_name:"Write",tool_use_id:"a",input:{}}});
    session.decidePermission(session.items.find(i=>i.kind==="permission")!.id,"deny");
    result("a",true);
    expect(read()?.last).toEqual({name:"Write",outcome:"denied"});
    expect(setup().read()).toBeUndefined();
    session.bindTools(true,()=>{});
    feed({...init,tools:["Write"],skills:["test"]});
    call("next","Read");
    expect(read()).toEqual({restricted:true});
  });
});
