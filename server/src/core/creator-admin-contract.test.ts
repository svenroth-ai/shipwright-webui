import { describe, expect, it } from "vitest";
import { adminSuggestion, completedOrganizationReply } from "./creator-admin-contract.js";
import type { ChatSession } from "../chat/chat-session.js";

const communication={kind:"communication",assistantId:"marketing",change:{add:["content"]}};
const json=(value:unknown)=>"Natural preview.\n```json\n"+JSON.stringify(value)+"\n```";
const user={kind:"user",id:"turn",text:"Please prepare an approval"};
const reply=(text:string,done=true)=>({kind:"assistant_text",id:"reply",text,done});
const session=(...items:unknown[])=>({snapshot:()=>({type:"snapshot",items})}) as unknown as ChatSession;

describe("organization response boundary",()=>{
  it("accepts only the completed latest turn and rejects malformed or repeated structured blocks",()=>{
    expect(completedOrganizationReply(session(user,reply(json({suggestion:communication}))))).toEqual({turnId:"turn",suggestion:communication});
    expect(completedOrganizationReply(session(user,reply(json({suggestion:communication}),false)))).toBeNull();
    expect(completedOrganizationReply(session(user,reply(json({suggestion:communication})),{...user,id:"new"}))).toBeNull();
    expect(completedOrganizationReply(session({...user,queued:true},reply(json({suggestion:communication}))))).toBeNull();
    expect(completedOrganizationReply(session(user,reply(json({suggestion:communication})+"\n"+json({suggestion:communication}))))).toBeNull();
    expect(completedOrganizationReply(session(user,reply(json({suggestion:communication,approved:true}))))).toBeNull();
  });
  it("accepts only typed incremental edits and allowlisted navigation",()=>{
    expect(adminSuggestion(communication)).toEqual(communication);
    expect(adminSuggestion({...communication,change:{add:["content"],remove:["content"]}})).toBeNull();
    expect(adminSuggestion({...communication,change:{add:["content"],replace:[]}})).toBeNull();
    expect(adminSuggestion({...communication,change:{add:["content","content"]}})).toBeNull();
    expect(adminSuggestion({...communication,change:{enabled:"yes"}})).toBeNull();
    expect(adminSuggestion({kind:"sharedDocument",document:"conventions",change:{append:"  Use headings.  "}})).toEqual({kind:"sharedDocument",document:"conventions",change:{append:"Use headings."}});
    expect(adminSuggestion({kind:"sharedDocument",document:"context",change:{append:"Rule"}})).toBeNull();
    expect(adminSuggestion({kind:"openSettings",assistantId:"marketing",section:"budget"})).not.toBeNull();
    expect(adminSuggestion({kind:"openSettings",assistantId:"marketing",section:"../../outside"})).toBeNull();
    expect(adminSuggestion({kind:"schedules",assistantId:"marketing",change:{work:{add:[{timezone:"Not/AZone"}]}}})).toBeNull();
  });
});
