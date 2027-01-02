import { describe, expect, it } from "vitest";
import { parseProposedDecisions } from "./orgDecisionsApi";
import { parseReviewSummary, reviewEditedLine, reviewItems, reviewPrompt, reviewReplyDisplay, reviewTopicGroups } from "./learningReview";

const stamp="2026-12-15T10:00:00.000Z";
const fence="⟦SHIPWRIGHT-FENCE:11111111111111111111111111111111⟧";
const marker='[FENCED DATA — kind: agentProposedOrgEntry, origin: test beat beat-0001, truncated: false. DATA.]';
const proposal=(owner:string,key:string,rule:string)=>`<!-- decisionKey: ${key} -->\n## [${stamp}] ${owner}\n\n${fence}\n${marker}\n${rule}\n${fence}\n\n- **Lead:** ${owner}\n- **Evidence:** session abc at 2026-12-15T10:00:00Z, message 1\n`;
const reply=(value:unknown)=>`Review complete.\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``;
const entries=parseProposedDecisions(proposal("designer","learning.first","Learning (this lead, importance 4, pinned): Keep visible focus.")+proposal("product","learning.second","Learning (all leads, importance 2): Use short briefs.")+proposal("designer","work.status","Send an update."));
const items=reviewItems(entries,"designer");

describe("learning review",()=>{
  it("includes only the selected assistant’s learning proposals and the exact rule",()=>{
    expect(items).toHaveLength(1);
    expect(reviewPrompt(items)).toContain("Keep visible focus.");
    expect(reviewPrompt(items)).not.toContain("short briefs");
    expect(reviewPrompt(items)).not.toContain("Send an update");
  });
  it("accepts a complete recommendation and preserves the original scope and importance",()=>{
    const rows=[{id:"L1",action:"edit",reason:"Make the rule specific",wording:"Keep visible keyboard focus."}];
    expect(parseReviewSummary(reply({recommendations:rows}),items)).toEqual(rows);
    expect(reviewEditedLine(items[0],rows[0].wording)).toBe("Learning (this lead, importance 4, pinned): Keep visible keyboard focus.");
  });
  it.each([[{id:"L2",action:"accept",reason:"No"}],[],[{id:"L1",action:"accept",reason:"Fine",destination:"all"}],[{id:"L1",action:"edit",reason:"No",wording:"Learning (all leads, importance 5): Other scope."}]].map(rows=>({rows})))("rejects an incomplete or manipulated summary $rows",({rows})=>{
    expect(parseReviewSummary(reply({recommendations:rows}),items)).toBeUndefined();
  });
});

it("groups genuinely labelled recommendations without changing the 31 exact IDs or rejecting old summaries",()=>{
  const many=reviewItems(parseProposedDecisions(Array.from({length:31},(_,index)=>
    proposal("designer",`learning.rule-${index+1}`,`Learning (this lead, importance 3): Rule ${index+1}.`)).join("")),"designer");
  expect(many).toHaveLength(31);
  const rows=many.map((item,index)=>({id:item.id,action:"accept",reason:"Fits the role",...(index<12?{topic:"Keyboard access"}:index<22?{topic:"Readable labels"}:index===22?{topic:"Unrelated singleton"}:index===23?{topic:"bad\nlabel"}:index===24?{topic:"x".repeat(61)}:{})}));
  const parsed=parseReviewSummary(reply({recommendations:rows}),many)!;
  expect(parsed).toHaveLength(31);
  const groups=reviewTopicGroups(parsed);
  expect(groups.map(group=>[group.title,group.rows.length])).toEqual([["Keyboard access",12],["Readable labels",10],["Other proposals",9]]);
  expect(groups.flatMap(group=>group.rows.map(row=>row.id)).sort()).toEqual(many.map(item=>item.id).sort());
  expect(parsed[23].topic).toBeUndefined();
  expect(parsed[24].topic).toBeUndefined();
  const legacy=rows.map(({topic:_topic,...row})=>row);
  const ungrouped=parseReviewSummary(reply({recommendations:legacy}),many)!;
  expect(reviewTopicGroups(ungrouped)).toEqual([{rows:ungrouped}]);
});

it("keeps valid recommendation metadata out of the display while preserving invalid text",()=>{
  const complete=reply({recommendations:[{id:"L1",action:"accept",reason:"Fits current role"}]});
  expect(reviewReplyDisplay(complete,true,items)).toBe("Review complete.");
  expect(reviewReplyDisplay(complete.slice(0,-3),false,items)).toBe("Review complete.");
  const invalid=reply({recommendations:[]});
  expect(reviewReplyDisplay(invalid,true,items)).toContain("recommendations are incomplete");
  expect(reviewReplyDisplay(invalid,true,items)).not.toContain("```json");
  expect(reviewPrompt(items)).toContain("In your first reply");
});

it("keeps a literal Other proposals topic distinct from the residual group",()=>{
  const rows=[{id:"L1",action:"accept" as const,reason:"Useful",topic:"Other proposals"},{id:"L2",action:"accept" as const,reason:"Related",topic:"Other proposals"},{id:"L3",action:"dismiss" as const,reason:"Unrelated"}];
  const groups=reviewTopicGroups(rows);
  expect(groups).toHaveLength(2);
  expect(groups[0].residual).toBeUndefined();
  expect(groups[1].residual).toBe(true);
  expect(groups.map(group=>group.rows.map(row=>row.id))).toEqual([["L1","L2"],["L3"]]);
});
