import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { INITIAL_CHAT_STATE } from "./chatReducer";
import { useChatSend } from "./useChatSend";
import type { AssistantOptions } from "../../types/chatWire";

type Args = Parameters<typeof useChatSend>[0];
const original:AssistantOptions={model:"claude-sonnet-5-5",mode:"dontAsk"};
const changed:AssistantOptions={model:"claude-haiku-5-5",mode:"plan"};
const clientId="114560b1-32ab-4281-a921-123456789abc";

describe("Managed assistant turn options",()=>{
  // @covers FR-01.88
  it.each(["too_many_chats","turn_running"] as const)("retains an unconfirmed receipt after %s until the original is acknowledged",code=>{
    const send=vi.fn(()=>true),accepted=vi.fn(),consume=vi.fn();
    const draft={text:" Review\n",paths:()=>[],attachments:[],snapshot:()=>({text:" Review\n",keys:[]}),consume,uploading:false} as unknown as Args["draft"];
    const args:Args={taskId:"conversation",taskState:"active",draft,sock:{state:{...INITIAL_CHAT_STATE,ready:true},connection:"open",send} as unknown as Args["sock"],onUnsupported:vi.fn(),creator:true,managed:true,assistantOptions:changed,creatorRecovery:{text:"Review",clientId,assistantOptions:original},onCreatorSent:accepted};
    const {result,rerender}=renderHook(useChatSend,{initialProps:args});
    act(()=>result.current.send());
    const refused={...args.sock.state,lastError:{code,nonce:1,message:"Busy",clientId}};
    rerender({...args,sock:{...args.sock,state:refused}});
    expect(result.current.managedSubmission).toMatchObject({clientId,assistantOptions:original});
    expect(send).toHaveBeenCalledTimes(1);
    expect(accepted).not.toHaveBeenCalled();
    act(()=>result.current.send());
    for(const call of [1,2]) expect(send).toHaveBeenNthCalledWith(call,{type:"send",text:"Review",clientId,assistantOptions:original});
    rerender({...args,sock:{...args.sock,state:{...refused,lastError:{...refused.lastError,nonce:2},items:[{kind:"user",id:"received",clientId,text:"Review",ts:0}]}}});
    expect(accepted).toHaveBeenCalledOnce();
    expect(consume).toHaveBeenCalledOnce();
    expect(result.current.managedSubmission).toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  });
  // @covers FR-01.88
  it("retries the same uncertain send with its original pair, then clears only a confirmed refusal",()=>{
    const send=vi.fn(()=>true);
    const accepted=vi.fn(),refresh=vi.fn(),submitted=vi.fn();
    const draft={text:"Review",paths:()=>[],attachments:[],snapshot:()=>({text:"Review",keys:[]}),consume:vi.fn(),uploading:false} as unknown as Args["draft"];
    const args:Args={taskId:"conversation",taskState:"active",draft,sock:{state:{...INITIAL_CHAT_STATE,ready:true},connection:"open",send} as unknown as Args["sock"],onUnsupported:vi.fn(),creator:true,managed:true,assistantOptions:changed,creatorRecovery:{text:"Review",clientId,assistantOptions:original},onCreatorSent:accepted,onManagedRefusal:refresh,onCreatorSubmitted:submitted};
    const {result,rerender}=renderHook(useChatSend,{initialProps:args});
    act(()=>result.current.send());
    expect(send).toHaveBeenLastCalledWith({type:"send",text:"Review",clientId,assistantOptions:original});
    const next=(code:"session_ended"|"assistant_options_refused",nonce:number):Args=>({...args,sock:{...args.sock,state:{...args.sock.state,lastError:{code,nonce,message:"Synthetic",clientId}}}});
    rerender(next("session_ended",1));
    expect(result.current.hasUnconfirmed).toBe(true);
    expect(accepted).not.toHaveBeenCalled();
    act(()=>result.current.send());
    expect(send).toHaveBeenLastCalledWith({type:"send",text:"Review",clientId,assistantOptions:original});
    rerender(next("assistant_options_refused",2));
    expect(result.current.hasUnconfirmed).toBe(false);
    expect(accepted).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(draft.consume).not.toHaveBeenCalled();
  });
});
