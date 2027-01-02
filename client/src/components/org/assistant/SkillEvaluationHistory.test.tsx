import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { SkillEvaluationHistoryButton } from "./SkillEvaluationHistory";
import { fetchAssistantPage, type AssistantPageView } from "../../../lib/assistantApi";
import { skillEvaluation, type EvaluationReport, type EvaluationState } from "../../../lib/skillEvaluationApi";

vi.mock("../../../lib/assistantApi",async importOriginal=>({...await importOriginal<typeof import("../../../lib/assistantApi")>(),fetchAssistantPage:vi.fn()}));
vi.mock("../../../lib/skillEvaluationApi",async importOriginal=>({...await importOriginal<typeof import("../../../lib/skillEvaluationApi")>(),skillEvaluation:vi.fn()}));

it("records a version-bound correction and explicitly replays the selected accepted baseline",async()=>{
  const accepted:EvaluationReport={comparisonId:"accepted",setId:"set",draftId:"draft",status:"applied",reportRevision:2,model:"sonnet",createdAt:"2027-01-02T12:00:00.000Z",kind:"comparison",summary:"Accepted",cases:[]};
  let state:EvaluationState={sets:[{setId:"set",revoked:false,cases:[{id:"A",input:"Check an icon",expected:"OK",reason:"Required",assessment:"objective",required:true,challenge:false},{id:"B",input:"Check another icon",expected:"FLAG",reason:"Challenge",assessment:"objective",required:true,challenge:true}]}],comparisons:[accepted],corrections:[]};
  const replay:EvaluationReport={...accepted,comparisonId:"replay",kind:"replay",status:"replayed",summary:"Replay verified",cases:[{id:"A",left:"OK",right:"OK",verdict:"tie",leftOutcome:"pass",rightOutcome:"pass"},{id:"B",left:"FLAG",right:"FLAG",verdict:"tie",leftOutcome:"pass",rightOutcome:"pass"}]};
  vi.mocked(fetchAssistantPage).mockResolvedValue({id:"designer",rev:9} as AssistantPageView);
  vi.mocked(skillEvaluation).mockImplementation(async(_id,request)=>{
    if(request.mode==="correction")state={...state,corrections:[{skill:"design-review",digest:"a".repeat(64),text:request.text,createdAt:"2027-01-02T12:01:00.000Z"}]};
    if(request.mode==="replay")state={...state,comparisons:[accepted,{...replay,comparisonId:request.requestId}],report:{...replay,comparisonId:request.requestId}};
    if(request.mode==="read"&&request.comparisonId===accepted.comparisonId)return {...state,report:accepted};
    return state;
  });
  render(<QueryClientProvider client={new QueryClient()}><SkillEvaluationHistoryButton assistantId="designer" disabled={false}/></QueryClientProvider>);
  expect(vi.mocked(skillEvaluation)).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Comparison history"}));
  const field=await screen.findByLabelText("Correction");
  fireEvent.change(field,{target:{value:"Distinguish names from symbol labels."}});
  fireEvent.click(screen.getByRole("button",{name:"Record for this version"}));
  expect(await screen.findByText("Distinguish names from symbol labels.",{exact:true})).toBeVisible();
  expect(vi.mocked(skillEvaluation)).toHaveBeenCalledWith("designer",{mode:"correction",assistantRevision:9,text:"Distinguish names from symbol labels."});
  expect(screen.getByRole("button",{name:"Repeat comparison"})).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("button",{name:"Accepted comparison"}),{key:"Enter"});
  await screen.findByRole("menuitemradio",{name:/2027/});
  fireEvent.click(screen.getAllByRole("menuitemradio").at(-1)!);
  fireEvent.click(screen.getByRole("button",{name:"Repeat comparison"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Saved comparison"})).toHaveTextContent("Repeat evaluation complete"));
  await waitFor(()=>expect(vi.mocked(skillEvaluation).mock.calls.filter(([,request])=>request.mode==="replay")).toEqual([["designer",{mode:"replay",comparisonId:"accepted",assistantRevision:9,requestId:expect.any(String)}]]));
  expect(screen.getByText("2 of 2 passed · 0 improved · 0 regressed · 0 uncertain · 0 still failing")).toBeVisible();
  expect(screen.getAllByText("Both passed · Required")).toHaveLength(2);
  expect(screen.getByText("Check an icon",{selector:".creator-result-input"})).toBeVisible();
});