import { afterEach, describe, expect, it, vi } from "vitest";
import { archiveAssistantChat, assignAssistantWork, assistantChatId, listAssistantChats, listAssistantWork, previewAssistantChatOutput, readAssistantChat, recoverAssistantChat, refreshAssistantChat, renameAssistantChat, saveAssistantChatContext } from "./assistantChatApi";

afterEach(()=>vi.unstubAllGlobals());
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
