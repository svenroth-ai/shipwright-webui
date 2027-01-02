import { describe, expect, it } from "vitest";
import { parseProposedDecisions } from "./orgDecisionsApi";
import { parseReviewSummary, reviewEditedLine, reviewItems, reviewPrompt } from "./learningReview";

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
