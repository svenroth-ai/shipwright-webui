/*
 * AssistantJob — the assistant page's header card (assistant-sessions WU 14B,
 * AS-9, mockup 07 marker 6): "Its job · the skill <name>". The skill name IS
 * the link: it opens the SKILL.md read-only in the existing viewer
 * (`OrgDocViewerModal`) through `leadwright skill show`; there is no separate
 * "Open SKILL.md" button. One Edit sits beside it and opens the wizard's
 * skill step as a dialog (`AssistantSkillEdit`, WU 9B); "Edit SKILL.md" edits
 * the file's text (`AssistantSkillMd`, FR-01.81).
 *
 * The control hint (decision 7) comes from `leadwright skill control-status`:
 * "Better put the skill under control" shows only for a skill that is not
 * under control, and never blocks anything. Its Fix creates a skill-check
 * task with control on (`CheckTaskButton`, WU 9B). Without a skill-check
 * folder in Leadwright's daemon config (reason `skill-check-root-unset`)
 * there is nothing to fix from here: the page says so and offers no Fix.
 * Both CLI reads show a pending state (CLI cold start ~1.1 s).
 */

import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Loader2 } from "lucide-react";

import { assistantKeys, cliErrorText, fetchAssistantControl, fetchAssistantSkillText, type AssistantPageView } from "../../../lib/assistantApi";
import { ApiError } from "../../../lib/externalApi";
import { OrgDocViewerModal } from "../OrgDocViewerModal";
import { EditButton } from "./assistantBits";
import { LegacySkillTask } from "./AssistantControlFix";
import { AssistantSkillEdit } from "./AssistantSkillEdit";
import { SkillImprovements } from "./SkillImprovement";
import { AssistantSkillMd } from "./AssistantSkillMd";

function ControlHint({ id, skill }: { id: string; skill: string }) {
  const control = useQuery({
    queryKey: assistantKeys.control(id),
    queryFn: () => fetchAssistantControl(id),
    retry: false,
    // Re-checked every time the page opens (the operator may have changed the
    // skill in between), but not on window focus: each read starts a
    // Leadwright process (~1-2 s). 9B's Fix invalidates the key.
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  if (control.isPending) {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 org-meta" data-testid="assistant-control-pending">
        <Loader2 size={12} className="animate-spin" aria-hidden="true" /> Checking whether the skill is under control…
      </span>
    );
  }
  if (control.isError) {
    if (control.error instanceof ApiError && control.error.payload.reason === "skill-check-root-unset") {
      return (
        <span className="org-meta" data-testid="assistant-control-unset">
          Control checks are not set up in Leadwright (its daemon config names no skill-check folder), so there is nothing to fix from here.
        </span>
      );
    }
    return (
      <span className="org-meta" data-testid="assistant-control-error">
        Couldn't check the skill: {cliErrorText(control.error)}
      </span>
    );
  }
  const status = control.data;
  if (!status.underControl) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2" data-testid="assistant-control-hint">
        <AlertTriangle size={13} className="text-[var(--warn)]" aria-hidden="true" />
        Better put the skill under control
        <LegacySkillTask assistantId={id} skill={skill} control label="Create control task" testId="assistant-control-fix" />
      </span>
    );
  }
  return (
    <span className="org-meta" data-testid="assistant-control-ok">
      {status.changedSinceControl ? "Under control, but the skill changed since then." : "The skill is under control."}
    </span>
  );
}

export function AssistantJob({ view }: { view: AssistantPageView }) {
  const [params] = useSearchParams();
  const [skillOpen, setSkillOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  return (
    <section className="org-panel" aria-labelledby="assistant-job-h" data-testid="assistant-job">
      <div className="org-panel-h">
        <h2 id="assistant-job-h">Its job</h2>
      </div>
      <div className="org-card org-rows">
        <div className="org-row">
          <span className="org-row-main assistant-job-main">
            the skill{" "}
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
          <EditButton ariaLabel="Edit the skill" testId="assistant-skill-edit" onClick={() => setEditOpen(true)} />
          <AssistantSkillMd key={view.id} assistantId={view.id} skill={view.skill} />
        </div>
        <div className="org-row">
          <ControlHint id={view.id} skill={view.skill} />
        </div>
        <SkillImprovements key={view.skill} id={view.id} initiallyOpen={params.get("skill") === "improve"} />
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
