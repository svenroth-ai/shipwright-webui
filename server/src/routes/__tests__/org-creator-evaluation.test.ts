import { Hono } from "hono";
import { expect,it,vi } from "vitest";
import { registerSkillCreatorRoute } from "../org-skill-creator.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import type { LeadwrightCliOutcome,runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { leadsRoot,write } from "./org-assistant.fixtures.js";
import { parse } from "../org-skill-creator-contract.js";

const draftId="11111111-1111-4111-8111-111111111111";
const otherDraft="22222222-2222-4222-8222-222222222222";
const setId="33333333-3333-4333-8333-333333333333";
const comparisonId="44444444-4444-4444-8444-444444444444";
const otherComparison="55555555-5555-4555-8555-555555555555";
const cases=[
  {id:"C1",input:"Icon button named Open settings",expected:"OK",reason:"Meaningful action",assessment:"objective",required:true,challenge:false},
  {id:"C2",input:"Icon button named Search icon",expected:"Explain whether the label conveys the action.",reason:"Challenge",assessment:"human",required:true,challenge:true},
];
const header={comparisonId,setId,draftId,status:"blind",reportRevision:1,model:"claude-sonnet",createdAt:"2027-01-02T10:30:00.000Z",kind:"comparison"};
const data={
  sets:[{setId,revoked:false,cases}],corrections:[],
  comparisons:[{...header,draftId:otherDraft,comparisonId:otherComparison,status:"declined"},header],
  report:{...header,summary:"CANDIDATE WINS",cases:[{id:"C1",left:"OK",right:"FLAG",verdict:"gain"},{id:"C2",left:"Answer A",right:"Answer B"}],
    current:{digest:"a".repeat(64),elapsedMs:20,costUsd:0.1},candidate:{digest:"b".repeat(64),elapsedMs:100,costUsd:0.2}}
};
const success=(evaluation:unknown):LeadwrightCliOutcome=>({kind:"ok",reply:{ok:true,command:"skill creator",contractVersion:2,creator:{evaluation}}});
function setup(...replies:LeadwrightCliOutcome[]){
  write();
  const run=vi.fn<typeof runLeadwrightOperatorCli>();
  for(const reply of replies)run.mockResolvedValueOnce(reply);
  const app=new Hono();
  registerSkillCreatorRoute(app,{leadsRoot,honoHost:"127.0.0.1",leadwrightCheckoutRoot:undefined,runOperatorCli:run,
    operatorGuard:createOperatorRouteGuard({policy:resolveTrustedOrigins({}),audit:()=>{}})});
  const post=(request:unknown,site="same-origin")=>app.request("/api/org/skill-creator/evaluation",{method:"POST",body:JSON.stringify(request),
    headers:{origin:"http://localhost:5173","sec-fetch-site":site,"content-type":"application/json"}});
  return {post,run};
}
const base={action:"evaluate",assistantId:"planner"};
it("rejects cross-site and malformed case sets before an authenticated call",async()=>{
  const {post,run}=setup(success({sets:[{setId,revoked:false,cases}],corrections:[],comparisons:[]}));
  const freeze={...base,mode:"freeze",permissionConfirmed:true,cases};
  expect((await post(freeze,"cross-site")).status).toBe(403);
  for(const invalid of [{...freeze,permissionConfirmed:false},{...freeze,cases:[cases[0],cases[0]]},{...freeze,cases:[{...cases[0],challenge:false},{...cases[1],challenge:false}]},{...freeze,tool:"Write"}]){
    expect((await post(invalid)).status).toBe(400);
  }
  expect(run).not.toHaveBeenCalled();
  expect((await post(freeze)).status).toBe(200);
  expect(run.mock.calls[0][2]).toMatchObject({requiredCreatorEvaluationVersion:1,input:{creator:freeze}});
});
it("scopes the catalogue and conceals all version identity evidence during blind judgement",async()=>{
  const {post,run}=setup(success(data));
  const request={...base,mode:"read",draftId,comparisonId};
  const response=await post(request);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const value=await response.json();
  expect(value.comparisons).toHaveLength(1);
  expect(value.report.summary).toBe("Instruction comparison only. Claude did not execute tools. Review both anonymous answers using the fixed criteria.");
  expect(value.report).not.toHaveProperty("candidate");
  expect(value.report).not.toHaveProperty("current");
  expect(value.report.cases[0]).not.toHaveProperty("verdict");
  expect(run.mock.calls[0][2]?.input).toEqual({creator:request});
});
it("forwards one explicitly identified run, refuses malformed report and unsupported runtime",async()=>{
  const {post,run}=setup(success({...data,report:{...data.report,comparisonId:otherComparison}}),{kind:"transport_failed",code:"command_unsupported",reason:"unsupported",outcomeUnknown:false});
  const request={...base,mode:"run",draftId,revision:2,assistantRevision:7,setId,comparisonId};
  expect((await post(request)).status).toBe(502);
  expect(run.mock.calls[0][2]).toMatchObject({timeoutMs:265000,requiredCreatorEvaluationVersion:1,input:{creator:request}});
  const older=await post({...base,mode:"read",draftId});
  expect(older.status).toBe(503);
  expect(await older.json()).toEqual({error:"creator_evaluation_unsupported"});
});
it("allows explicit comparison identity only on the normal save-and-activate or activate routes",()=>{
  const action={action:"saveAndActivate",revision:2,assistantRevision:7,comparisonId};
  expect(parse(action)).toEqual(action);
  expect(parse({...action,action:"activate"})).toEqual({...action,action:"activate"});
  expect(parse({...action,action:"restore"})).toBeNull();
  expect(parse({...action,comparisonId:"wrong"})).toBeNull();
});

it("rejects a successful run envelope without a persisted report",async()=>{
  const {post}=setup(success({sets:data.sets,comparisons:data.comparisons,corrections:[]}));
  const request={...base,mode:"run",draftId,revision:2,assistantRevision:7,setId,comparisonId};
  expect((await post(request)).status).toBe(502);
});

it("retains the historical report header when a revoked set no longer exposes its answers",async()=>{
  const historical={...header,status:"applied"};
  const {post}=setup(success({sets:[{setId,revoked:true,cases}],corrections:[],comparisons:[historical],report:{...historical,summary:"This version was explicitly accepted.",cases:[]}}));
  const response=await post({...base,mode:"read",comparisonId});
  expect(response.status).toBe(200);
  expect((await response.json()).report.cases).toEqual([]);
});

it("exposes paired outcomes only after unblinding and rejects a single side outcome",async()=>{
  const completed={...header,status:"eligible"};
  const rows=[{...data.report.cases[0],leftOutcome:"fail",rightOutcome:"pass"},{...data.report.cases[1],verdict:"tie",leftOutcome:"fail",rightOutcome:"fail"}];
  const payload={...data,comparisons:[completed],report:{...data.report,...completed,cases:rows}};
  const {post}=setup(success(payload),success({...payload,report:{...payload.report,cases:[{...rows[0],rightOutcome:undefined},rows[1]]}}));
  const request={...base,mode:"read",comparisonId};
  const response=await post(request);
  expect(response.status).toBe(200);
  expect((await response.json()).report.cases[1]).toMatchObject({leftOutcome:"fail",rightOutcome:"fail"});
  expect((await post(request)).status).toBe(502);
});
