import { afterEach, expect, it, vi } from "vitest";
import { skillEvaluation, comparisonResultText, type EvaluationReport } from "./skillEvaluationApi";

afterEach(()=>vi.unstubAllGlobals());
it("preserves exact operator request and storage-disabled response policy",async()=>{
  const state={sets:[],comparisons:[],corrections:[]};
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify(state),{status:200}));
  vi.stubGlobal("fetch",fetcher);
  const request={mode:"read" as const,draftId:"draft",comparisonId:"exact"};
  expect(await skillEvaluation("designer",request)).toEqual(state);
  expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("/skill-creator/evaluation"),expect.objectContaining({method:"POST",cache:"no-store",body:JSON.stringify({action:"evaluate",assistantId:"designer",...request})}));
});
it("does not turn missing outcomes into known successes",()=>{
  const report={cases:[{id:"A",left:"FLAG",right:"FLAG",verdict:"tie"}]} as EvaluationReport;
  expect(comparisonResultText(report)).toBe("0 improved · 0 regressed · 0 uncertain");
  expect(comparisonResultText({...report,cases:[{...report.cases[0],leftOutcome:"fail",rightOutcome:"fail"}]})).toBe("0 of 1 passed · 0 improved · 0 regressed · 0 uncertain · 1 still failing");
});