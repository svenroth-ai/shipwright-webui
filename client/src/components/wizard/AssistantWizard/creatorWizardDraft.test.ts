import { describe, expect, it } from "vitest";
import { INITIAL_STATE } from "./assistantWizardState";
import { creatorWizardSnapshot, restoreCreatorWizard } from "./creatorWizardDraft";
import type { ObservationSources } from "../../../lib/assistantWizardApi";

describe("assistant creator setup drafts", () => {
  it("retains explicit access, source selection, budget and skill while requiring the skill check again", () => {
    const answers = {...INITIAL_STATE.answers,name:"Synthetic UX",id:"synthetic-ux",stage:"proposes" as const,readRoots:"C:/synthetic/project",budgetUsd:"4",checkedSkill:"old-check",skillChoice:{kind:"folder" as const,folder:"C:/synthetic/skill"}};
    const sources:ObservationSources={claude:{mode:"sessions",sessions:[{sessionId:"synthetic-session",project:"C:/synthetic/project",history:{start:{kind:"all"}}}]},codex:{mode:"none"},modes:{claude:{learnFromMe:true,followWork:false}}};
    const restored=restoreCreatorWizard(creatorWizardSnapshot({mode:"assistant"},answers,sources));
    expect(restored.answers).toMatchObject({name:answers.name,stage:answers.stage,readRoots:answers.readRoots,budgetUsd:"4",skillChoice:answers.skillChoice,checkedSkill:null});
    expect(restored.sources).toEqual(sources);
  });
  it("does not trust malformed source selection or a saved check result",()=>{
    const restored=restoreCreatorWizard({wizard:{answers:{checkedSkill:"stale",stage:"invalid"},sources:{claude:{mode:"sessions",sessions:[{project:"synthetic",history:{start:{kind:"wrong"}}}]},codex:{mode:"none"}}}});
    expect(restored.answers.checkedSkill).toBeNull();
    expect(restored.answers.stage).toBeUndefined();
    expect(restored.sources).toBeUndefined();
  });
});
