import { fireEvent,render,screen,within,waitFor } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { expect,it,vi } from "vitest";
import { CaseSetEditor,EvaluationReportView,SkillEvaluationPanel } from "./SkillEvaluationPanel";
import { useComparisonCaseDraft,useSkillEvaluation } from "./useSkillEvaluation";
import { skillEvaluation, type EvaluationRequest, type EvaluationState, type EvaluationSet, type EvaluationReport } from "../../../lib/skillEvaluationApi";
vi.mock("../../../lib/skillEvaluationApi",async importOriginal=>({...await importOriginal<typeof import("../../../lib/skillEvaluationApi")>(),skillEvaluation:vi.fn()}));
const cases:EvaluationSet["cases"]=[
  {id:"C1",input:"Name: Search icon",expected:"FLAG",reason:"Symbol alone",assessment:"objective",required:true,challenge:false},
  {id:"C2",input:"Name: Open settings",expected:"Explains the action",reason:"Challenge",assessment:"human",required:true,challenge:true},
];
const set={setId:"set",revoked:false,cases};
const report:EvaluationReport={comparisonId:"comparison",setId:"set",draftId:"draft",status:"blind",reportRevision:1,model:"sonnet",createdAt:"2027-01-02T12:00:00.000Z",kind:"comparison",summary:"Review both answers.",cases:[{id:"C1",left:"FLAG",right:"OK"},{id:"C2",left:"Meaningful action.",right:"Icon description."}]};

it("freezes only explicitly approved distinct cases and never imports a learning's text",()=>{
  const onFreeze=vi.fn();
  function Editor(){const draft=useComparisonCaseDraft();return <CaseSetEditor lines={[]} busy={false} onFreeze={onFreeze} draft={draft}/>;}
  render(<Editor/>);
  for(const [i,example] of cases.entries()){
    if(i>0)fireEvent.click(screen.getByRole("button",{name:`Case ${i+1}: New example`}));
    const group=screen.getByRole("group",{name:`Case ${i+1}`});
    fireEvent.change(within(group).getByLabelText("Input"),{target:{value:example.input}});
    fireEvent.change(within(group).getByLabelText("Expected answer"),{target:{value:example.expected}});
    fireEvent.change(within(group).getByLabelText("Why this case matters"),{target:{value:example.reason}});
  }
  const submit=screen.getByRole("button",{name:"Freeze case set"});
  expect(submit).toBeDisabled();
  fireEvent.click(screen.getByLabelText("I confirm that these are approved or anonymised examples and may be tested with Claude."));
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  expect(onFreeze).toHaveBeenCalledWith([expect.objectContaining({challenge:false,input:cases[0].input}),expect.objectContaining({challenge:true,input:cases[1].input})]);
});
it("blinds both answers until judgement and distinguishes a blocked comparison from approval",()=>{
  const onJudge=vi.fn(),onDecline=vi.fn();
  const {rerender}=render(<EvaluationReportView report={report} set={set} busy={false} onJudge={onJudge} onDecline={onDecline} votes={{}} onVote={vi.fn()}/>);
  expect(screen.getByText("Answer A")).toBeVisible();
  expect(screen.getByText("Answer B")).toBeVisible();
  expect(screen.queryByText("Current skill",{exact:true})).toBeNull();
  expect(screen.queryByText("Proposed skill",{exact:true})).toBeNull();
  expect(screen.getByRole("button",{name:"Submit judgements"})).toBeDisabled();
  rerender(<EvaluationReportView report={{...report,status:"blocked",cases:[{id:"C1",left:"FLAG",right:"OK",verdict:"loss"},{id:"C2",left:"Meaningful action.",right:"Icon description.",verdict:"loss"}]}} set={set} busy={false} onJudge={onJudge} onDecline={onDecline} votes={{}} onVote={vi.fn()}/>);
  expect(screen.getByText("The revised skill did not pass the agreed checks")).toBeVisible();
  expect(screen.getByText("0 improved · 2 regressed · 0 uncertain")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Keep current skill"}));
  expect(onDecline).toHaveBeenCalledTimes(1);
  expect(onJudge).not.toHaveBeenCalled();
});

it("keeps unsaved example text when the sidebar is replaced by the mobile sheet",()=>{
  function Surface({mobile}:{mobile:boolean}) {
    const draft=useComparisonCaseDraft();
    return <CaseSetEditor key={mobile?"sheet":"sidebar"} draft={draft} lines={[]} busy={false} onFreeze={()=>undefined}/>;
  }
  const {rerender}=render(<Surface mobile={false}/>);
  fireEvent.change(screen.getByLabelText("Input"),{target:{value:"Read an icon-only button."}});
  fireEvent.change(screen.getByLabelText("Expected answer"),{target:{value:"OK"}});
  rerender(<Surface mobile/>);
  expect(screen.getByLabelText("Input")).toHaveValue("Read an icon-only button.");
  expect(screen.getByLabelText("Expected answer")).toHaveValue("OK");
});

it("uses the frozen case set for an explicit comparison and keeps a blocked version inactive",async()=>{
  const baseline:EvaluationState={sets:[set],comparisons:[],corrections:[]};
  const blocked:EvaluationReport={...report,status:"blocked",cases:report.cases.map(row=>({...row,verdict:"loss"}))};
  let saved=baseline;
  vi.mocked(skillEvaluation).mockImplementation(async(_assistant,request:EvaluationRequest)=>{
    if(request.mode==="run") {
      const persisted={...blocked,comparisonId:request.comparisonId};
      saved={...baseline,comparisons:[persisted],report:persisted};
    }
    if(request.mode==="decline"&&saved.report){
      const persisted={...saved.report,status:"declined" as const,cases:[]};
      saved={...baseline,comparisons:[persisted],report:persisted};
    }
    return saved;
  });
  function Surface(){const controller=useSkillEvaluation("designer","draft",2);return <><output>{controller.permitted?"Use allowed":"Use blocked"}</output><SkillEvaluationPanel controller={controller} draftId="draft" revision={2} assistantRevision={4} prepared busy={false} lines={[]}/></>}
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><Surface/></QueryClientProvider>);
  const compare=await screen.findByRole("button",{name:"Compare both versions"});
  expect(vi.mocked(skillEvaluation).mock.calls.every(([,request])=>request.mode==="read")).toBe(true);
  fireEvent.click(compare);
  await screen.findByRole("heading",{name:"The revised skill did not pass the agreed checks"});
  expect(screen.getByText("Use blocked",{exact:true})).toBeVisible();
  expect(vi.mocked(skillEvaluation).mock.calls.find(([,request])=>request.mode==="run")?.[1]).toEqual(expect.objectContaining({mode:"run",setId:"set",draftId:"draft",revision:2,assistantRevision:4,comparisonId:expect.any(String)}));
  fireEvent.click(screen.getByRole("button",{name:"Keep current skill"}));
  await screen.findByRole("heading",{name:"Current skill kept"});
  await waitFor(()=>expect(screen.getByText("Use blocked",{exact:true})).toBeVisible());
  expect(vi.mocked(skillEvaluation).mock.calls.filter(([,request])=>request.mode==="run")).toHaveLength(1);
});

it("blocks using a latest eligible comparison when another report is displayed, and restores the exact latest revision",async()=>{
  const eligible:EvaluationReport={...report,status:"eligible",comparisonId:"latest",reportRevision:4};
  const historical:EvaluationReport={...report,status:"blocked",comparisonId:"earlier",reportRevision:2};
  vi.mocked(skillEvaluation).mockImplementation(async(_id,request)=>({sets:[set],corrections:[],comparisons:[historical,eligible],report:request.mode==="read"&&request.comparisonId==="earlier"?historical:eligible}));
  function Surface(){const controller=useSkillEvaluation("designer","draft",2);return <><output>{controller.comparisonId?`${controller.comparisonId}:${controller.comparisonRevision}`:"Use blocked"}</output><button onClick={()=>controller.setReportId("earlier")}>View historical</button><SkillEvaluationPanel controller={controller} draftId="draft" revision={2} assistantRevision={4} prepared busy={false} lines={[]}/></>}
  render(<QueryClientProvider client={new QueryClient()}><Surface/></QueryClientProvider>);
  await screen.findByText("latest:4");
  fireEvent.click(screen.getByRole("button",{name:"View historical"}));
  expect(await screen.findByText("Use blocked",{exact:true})).toBeVisible();
  await screen.findByRole("heading",{name:"The revised skill did not pass the agreed checks"});
  fireEvent.click(screen.getByRole("button",{name:"Return to latest comparison"}));
  expect(await screen.findByText("latest:4")).toBeVisible();
});

it("keeps blind votes across a replaced panel and isolates a newer report revision",async()=>{
  const blind={...report,reportRevision:1};
  vi.mocked(skillEvaluation).mockResolvedValue({sets:[set],corrections:[],comparisons:[blind],report:blind});
  function Surface({mobile}:{mobile:boolean}) {
    const controller=useSkillEvaluation("designer","draft",2);
    return <><button onClick={()=>controller.vote(blind,"C2","left","pass")}>Choose left judgement</button><output>{controller.votesFor({...blind,reportRevision:2}).C2?.left??"New revision has no votes"}</output><SkillEvaluationPanel key={mobile?"sheet":"sidebar"} controller={controller} draftId="draft" revision={2} assistantRevision={4} prepared busy={false} lines={[]}/></>;
  }
  const cache=new QueryClient();
  const show=(mobile:boolean)=><QueryClientProvider client={cache}><Surface mobile={mobile}/></QueryClientProvider>;
  const {rerender}=render(show(false));
  await screen.findByRole("button",{name:"Judgement for Answer A in C2"});
  fireEvent.click(screen.getByRole("button",{name:"Choose left judgement"}));
  expect(screen.getByRole("button",{name:"Judgement for Answer A in C2"})).toHaveTextContent("Meets criteria");
  rerender(show(true));
  expect(screen.getByRole("button",{name:"Judgement for Answer A in C2"})).toHaveTextContent("Meets criteria");
  expect(screen.getByText("New revision has no votes")).toBeVisible();
});

it("cancels revoke confirmation when selecting another set and selects the exact newly frozen set",async()=>{
  const second={...set,setId:"second"};
  let state:EvaluationState={sets:[set,second],comparisons:[],corrections:[]};
  vi.mocked(skillEvaluation).mockImplementation(async(_id,request)=>{
    if(request.mode==="freeze")state={...state,sets:[...state.sets,{setId:"new",revoked:false,cases:request.cases}]};
    return state;
  });
  function Surface(){const controller=useSkillEvaluation("designer","draft",2);return <SkillEvaluationPanel controller={controller} draftId="draft" revision={2} assistantRevision={4} prepared busy={false} lines={[]}/>}
  render(<QueryClientProvider client={new QueryClient()}><Surface/></QueryClientProvider>);
  const selector=await screen.findByRole("button",{name:"Frozen case set"});
  expect(selector).toHaveTextContent("Case set 2");
  fireEvent.click(screen.getByRole("button",{name:"Revoke case set"}));
  expect(screen.getByRole("button",{name:"Revoke set"})).toBeVisible();
  fireEvent.keyDown(selector,{key:"Enter"});
  fireEvent.click(await screen.findByRole("menuitemradio",{name:/Case set 1/}));
  expect(screen.queryByRole("button",{name:"Revoke set"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Set comparison cases"}));
  for(const [i,example] of cases.entries()){
    if(i>0)fireEvent.click(screen.getByRole("button",{name:`Case ${i+1}: New example`}));
    fireEvent.change(screen.getByLabelText("Input"),{target:{value:example.input+" New test"}});
    fireEvent.change(screen.getByLabelText("Expected answer"),{target:{value:example.expected}});
    fireEvent.change(screen.getByLabelText("Why this case matters"),{target:{value:example.reason}});
  }
  fireEvent.click(screen.getByLabelText("I confirm that these are approved or anonymised examples and may be tested with Claude."));
  fireEvent.click(screen.getByRole("button",{name:"Freeze case set"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Frozen case set"})).toHaveTextContent("Case set 3"));
  expect(vi.mocked(skillEvaluation).mock.calls.some(([,request])=>request.mode==="revoke")).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"Compare both versions"}));
  await waitFor(()=>expect(vi.mocked(skillEvaluation).mock.calls.some(([,request])=>request.mode==="run"&&request.setId==="new")).toBe(true));
});

it("distinguishes unchanged failures from unchanged passing cases in collapsed rows",()=>{
  const outcome:EvaluationReport={...report,status:"blocked",cases:[{id:"C1",left:"OK",right:"OK",verdict:"tie",leftOutcome:"fail",rightOutcome:"fail"},{id:"C2",left:"Meaningful action.",right:"Meaningful action.",verdict:"tie",leftOutcome:"pass",rightOutcome:"pass"}]};
  render(<EvaluationReportView report={outcome} set={set} busy={false} onJudge={()=>undefined} votes={{}} onVote={()=>undefined}/>);
  expect(screen.getByText("1 of 2 passed · 0 improved · 0 regressed · 0 uncertain · 1 still failing")).toBeVisible();
  expect(screen.getByText("Both failed · Required")).toBeVisible();
  expect(screen.getByText("Both passed · Required")).toBeVisible();
  expect(screen.getByText("Name: Search icon",{selector:".creator-result-input"})).toBeVisible();
});
