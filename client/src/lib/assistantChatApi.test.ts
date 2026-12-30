import { afterEach, describe, expect, it, vi } from "vitest";
import { readAssistantChatOptions, archiveAssistantChat, assignAssistantWork, assistantChatId, listAssistantChats, listAssistantWork, previewAssistantChatOutput, readAssistantChat, recoverAssistantChat, refreshAssistantChat, renameAssistantChat, saveAssistantChatContext } from "./assistantChatApi";

afterEach(()=>vi.unstubAllGlobals());
describe("managed assistant options",()=>{
  const model="claude-sonnet-5-6";
  const valid={models:[model,"claude-opus-5-6","claude-haiku-5-5"],modes:["dontAsk","plan"],defaultModel:model,defaultMode:"dontAsk"};
  // @covers FR-01.88
  it("reads the current assistant policy without caching or duplicating choices",async()=>{
    const fetcher=vi.fn(async()=>Response.json({...valid,models:[...valid.models,model],modes:[...valid.modes,"plan"]}));
    vi.stubGlobal("fetch",fetcher);
    await expect(readAssistantChatOptions("design/team")).resolves.toEqual(valid);
    expect(fetcher).toHaveBeenCalledWith("/api/org/assistant-chats/options/design%2Fteam",{cache:"no-store"});
  });
  // @covers FR-01.88
  it("distinguishes absent feature support from a failed policy lookup",async()=>{
    vi.stubGlobal("fetch",vi.fn()
      .mockResolvedValueOnce(new Response(null,{status:404}))
      .mockResolvedValueOnce(Response.json({error:"assistant_chat_options_unsupported"},{status:503}))
      .mockResolvedValueOnce(Response.json({error:"assistant_options_unavailable"},{status:503})));
    await expect(readAssistantChatOptions("ux")).resolves.toBeNull();
    await expect(readAssistantChatOptions("ux")).resolves.toBeNull();
    await expect(readAssistantChatOptions("ux")).rejects.toMatchObject({code:"assistant_options_unavailable"});
  });
  // @covers FR-01.88
  it.each([{models:[]},{models:[model,"--extra"]},{modes:["dontAsk","bypassPermissions"]},{defaultModel:"unlisted"},{defaultMode:"bypassPermissions"},{modes:["plan"]}])("rejects a malformed menu %j",async invalid=>{
    vi.stubGlobal("fetch",vi.fn(async()=>Response.json({...valid,...invalid})));
    await expect(readAssistantChatOptions("ux")).rejects.toThrow("Invalid assistant chat options");
  });
});

describe("scoped assistant conversation API",()=>{
  it("uses guarded POST with exact revision and scope for every browser action",async()=>{
    const fetcher=vi.fn(async()=>new Response(JSON.stringify({ok:true})));
    vi.stubGlobal("fetch",fetcher);
    const id=assistantChatId();
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    await listAssistantChats("Design",true);
    await listAssistantChats();
    await readAssistantChat(id);
    await renameAssistantChat(id,2,"Revised");
    await archiveAssistantChat(id,3,false);
    await saveAssistantChatContext({contextId:id,revision:3,name:"Product",brief:"Synthetic",assistantIds:["designer"],references:[],learnings:[]});
    await refreshAssistantChat(id,4);
    await listAssistantWork();
    await assignAssistantWork(id,4,id,"designer","Check");
    await previewAssistantChatOutput(id,"output");
    await recoverAssistantChat(id,5);
    expect(fetcher.mock.calls.map(call=>JSON.parse((call as unknown as [string,RequestInit])[1].body as string))).toEqual([
      {action:"list",query:"Design",archived:true},{action:"list"},{action:"read",conversationId:id},{action:"rename",conversationId:id,revision:2,title:"Revised"},{action:"archive",conversationId:id,revision:3,archived:false},{action:"contextSave",contextId:id,revision:3,name:"Product",brief:"Synthetic",assistantIds:["designer"],references:[]},{action:"refresh",conversationId:id,revision:4},{action:"board"},{action:"assign",conversationId:id,revision:4,requestId:id,target:"designer",brief:"Check"},{action:"preview",conversationId:id,outputId:"output"},{revision:5},
    ]);
    expect(fetcher).toHaveBeenLastCalledWith("/api/org/assistant-chats/"+id+"/recover",expect.objectContaining({method:"POST"}));
  });
  it("does not treat refusal as success",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({error:"conflict"}),{status:409})));
    await expect(listAssistantChats()).rejects.toBeDefined();
    await expect(recoverAssistantChat("conversation",4)).rejects.toBeDefined();
  });
});
