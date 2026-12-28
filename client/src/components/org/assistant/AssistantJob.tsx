/*
 * AssistantJob — the assistant page's header card (assistant-sessions WU 14B,
 * AS-9, mockup 07 marker 6): "Its job · the skill <name>". The skill name IS
 * the link: it opens the SKILL.md read-only in the existing viewer
 * (`OrgDocViewerModal`) through `leadwright skill show`; there is no separate
 * "Open SKILL.md" button. One Edit sits beside it and opens the wizard's
 * skill step as a dialog (`AssistantSkillEdit`, WU 9B); "Edit SKILL.md" edits
 * the file's text (`AssistantSkillMd`, FR-01.81).
 *
 * A read-only overview loads with the page. The full check runs on request.
 */

import { AssistantSharedSkills } from "./AssistantSharedSkills";
import type { SharedSkillSnapshot } from "../../../lib/sharedSkillApi";
import { PreviousSkill } from "./PreviousSkill";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { assistantKeys, fetchAssistantSkillText, type AssistantPageView } from "../../../lib/assistantApi";
import { isReusableSkillVersion } from "../../../lib/skillEvolutionApi";
import { OrgDocViewerModal } from "../OrgDocViewerModal";
import { EditButton } from "./assistantBits";
import { LearningFocus } from "./LearningFocus";
import { AssistantSkillOverview } from "./AssistantSkillOverview";
import { AssistantSkillEdit } from "./AssistantSkillEdit";
import { SkillImprovements } from "./SkillImprovement";
import { SkillConsolidation } from "./SkillConsolidation";
import { SkillEvolutionButton } from "./SkillEvolution";
import { AssistantSkillMd } from "./AssistantSkillMd";

export function AssistantJob({ view, shared, sharedError, onSharedRetry }: { view: AssistantPageView; shared?: SharedSkillSnapshot; sharedError?: boolean; onSharedRetry?: () => void }) {
  const [params] = useSearchParams();
  const [skillOpen, setSkillOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  return (
    <section className="org-panel assistant-job" aria-labelledby="assistant-job-h" data-testid="assistant-job">
      <div className="org-panel-h">
        <h2 id="assistant-job-h">Its job</h2>
      </div>
      <div className="org-card org-rows assistant-job-content">
        <AssistantSkillOverview key={JSON.stringify([view.id, view.skill])} id={view.id} skill={view.skill} readOnly={view.bundledObserver} />
        <LearningFocus key={view.id} view={view} />
        <div className="org-row assistant-skill-tools">
          <span className="org-row-main assistant-job-main">
            {view.bundledObserver ? "Watcher skill" : shared ? "Own skill" : "Skill"}{" "}
            <button
              type="button"
              onClick={() => setSkillOpen(true)}
              title="Opens SKILL.md, read-only"
              data-testid="assistant-skill-link"
              className="assistant-skill-link"
            >
              /{view.skill}
            </button>
          </span>
          <EditButton ariaLabel={view.bundledObserver ? "Change skill" : "Edit the skill"} testId="assistant-skill-edit" onClick={() => setEditOpen(true)} />
          {!view.bundledObserver && !isReusableSkillVersion(view.skill) && <AssistantSkillMd key={view.id} assistantId={view.id} skill={view.skill} />}
          {!view.bundledObserver && <PreviousSkill key={JSON.stringify([view.id,view.skill,view.rev])} view={view} />}
        </div>
        {shared && <AssistantSharedSkills view={view} snapshot={shared} />}
        {sharedError && <p className="org-row org-muted" role="alert">Shared skills could not be checked. <button type="button" className="btn-outline btn-row-level" onClick={onSharedRetry}>Try again</button></p>}
        {!view.bundledObserver && <SkillImprovements key={view.skill} id={view.id} initiallyOpen={params.get("skill") === "improve"}
          changes={<SkillEvolutionButton id={view.id} skill={view.skill} />}
          consolidate={<SkillConsolidation id={view.id} skill={view.skill} />}
        />}
      </div>
      {editOpen && <AssistantSkillEdit view={view} onClose={() => setEditOpen(false)} />}
      {skillOpen && (
        <OrgDocViewerModal
          open={skillOpen}
          onOpenChange={setSkillOpen}
          title={`${view.skill}/SKILL.md`}
          queryKey={assistantKeys.skill(view.id)}
          fetcher={() => fetchAssistantSkillText(view.id)}
        />
      )}
    </section>
  );
}
