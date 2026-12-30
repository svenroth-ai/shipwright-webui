import { describe, expect, it } from "vitest";
import { creatorSetup, creatorSetupRequest, creatorSetupReply } from "./org-creator-setup-contract.js";

const id = "00000000-0000-4000-8000-000000000001";

describe("assistant creator setup contract", () => {
  it("preserves edited setup and binds the exact draft revision", () => {
    const setup = {name:"Designer",mode:"watcher",stage:"watches",contextId:id,contextRevision:2,wizard:{step:"access"}};
    const request = creatorSetupRequest({action:"setupSave",setupRevision:3,setup},id);
    expect(request).toEqual({action:"setupSave",draftId:id,setupRevision:3,setup});
    expect(creatorSetupReply({draftId:id,setupRevision:4,setup,private:"hidden"},request!)).toEqual({draftId:id,setupRevision:4,setup});
    expect(creatorSetupReply({draftId:id,setupRevision:4,setup:null},request!)).toEqual({draftId:id,setupRevision:4,setup:null});
    expect(creatorSetupReply({draftId:"other",setupRevision:4,setup},request!)).toBeNull();
    expect(creatorSetupRequest({action:"setupRead"},id)).toEqual({action:"setupRead",draftId:id});
  });
  it("lists legacy and scoped drafts without internal fields", () => {
    const request = creatorSetupRequest({action:"listDrafts"},undefined)!;
    const drafts = [{draftId:null,revision:0,setupRevision:0,title:"Legacy"},{draftId:id,revision:1,setupRevision:2,title:"Designer",workspaceId:id}];
    expect(creatorSetupReply({drafts},request)).toEqual({drafts});
    expect(creatorSetupReply({drafts:[{...drafts[1],workspaceId:"bad"}]},request)).toBeNull();
    expect(creatorSetupReply({drafts:[]},request)).toEqual({drafts:[]});
    expect(creatorSetupRequest({action:"listDrafts"},id)).toBeNull();
  });
  it.each([null,[],{name:5},{purpose:"x".repeat(6001)},{stage:"admin"},{mode:"unknown"},{contextId:"wrong"},{contextRevision:-1},{wizard:[]},{wizard:{text:"x".repeat(65537)}},{secret:"hidden"}])("refuses invalid setup %#", value => {
    expect(creatorSetup(value)).toBeNull();
  });
  it("forbids unknown request fields and wizard fields in suggestions", () => {
    expect(creatorSetup({wizard:{}},false)).toBeNull();
    expect(creatorSetupRequest({action:"setupRead",ignore:true},id)).toBeNull();
    expect(creatorSetupRequest({action:"setupRead"},"bad")).toBeNull();
    expect(creatorSetupReply(null,{action:"setupRead",draftId:id})).toBeNull();
  });
});
it("projects only checked assistant-bound catalogue metadata and version marker",()=>{
  const request={action:"listDrafts" as const};
  const draft={draftId:id,revision:1,setupRevision:0,title:"Draft",sourceAssistantId:"planner",learningCount:4096,savedSkill:"design-brief",privatePath:"never"};
  expect(creatorSetupReply({sourceDrafts:true,drafts:[draft]},request)).toEqual({sourceDrafts:true,drafts:[{draftId:id,revision:1,setupRevision:0,title:"Draft",sourceAssistantId:"planner",learningCount:4096,savedSkill:"design-brief",workspaceId:undefined}]});
  for(const changed of [{...draft,learningCount:4097},{...draft,sourceAssistantId:"../private"},{...draft,savedSkill:"../private"},{...draft,learningCount:undefined}])expect(creatorSetupReply({sourceDrafts:true,drafts:[changed]},request)).toBeNull();
});
