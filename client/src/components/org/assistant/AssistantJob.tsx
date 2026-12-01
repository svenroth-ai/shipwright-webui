/*
 * AssistantJob — the assistant page's header card (assistant-sessions WU 14B,
 * AS-9, mockup 07 marker 6): "Its job · the skill <name>". The skill name IS
 * the link: it opens the SKILL.md read-only in the existing viewer
 * (`OrgDocViewerModal`) through `leadwright skill show`; there is no separate
 * "Open SKILL.md" button. One Edit sits beside it, wired by WU 9B.
 *
 * The control hint (decision 7) comes from `leadwright skill control-status`:
 * "Better put the skill under control" shows only for a skill that is not
 * under control, and never blocks anything. Its Fix is wired by WU 9B. Both
 * CLI reads show a pending state (CLI cold start ~1.1 s).
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Loader2 } from "lucide-react";

import { assistantKeys, cliErrorText, fetchAssistantControl, fetchAssistantSkillText, type AssistantPageView } from "../../../lib/assistantApi";
import { OrgDocViewerModal } from "../OrgDocViewerModal";
import { LaterButton } from "./assistantBits";

function ControlHint({ id }: { id: string }) {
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
      <span role="status" className="inline-flex items-center gap-1.5 text-[12px] text-[var(--muted)]" data-testid="assistant-control-pending">
        <Loader2 size={12} className="animate-spin" aria-hidden="true" /> Checking whether the skill is under control…
      </span>
    );
  }
  if (control.isError) {
    return (
      <span className="text-[12px] text-[var(--muted)]" data-testid="assistant-control-error">
        Couldn't check the skill: {cliErrorText(control.error)}
      </span>
    );
  }
  const status = control.data;
  if (!status.underControl) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--ink)]" data-testid="assistant-control-hint">
        <AlertTriangle size={13} className="text-[var(--warn)]" aria-hidden="true" />
        Better put the skill under control
        <LaterButton label="Fix" ariaLabel="Fix: put the skill under control" testId="assistant-control-fix" />
      </span>
    );
  }
  return (
    <span className="text-[12px] text-[var(--muted)]" data-testid="assistant-control-ok">
      {status.changedSinceControl ? "Under control, but the skill changed since then." : "The skill is under control."}
    </span>
  );
}

export function AssistantJob({ view }: { view: AssistantPageView }) {
  const [skillOpen, setSkillOpen] = useState(false);

  return (
    <section className="log-mast glass-card" aria-labelledby="assistant-job-h" data-testid="assistant-job">
      <div className="lm-mid">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="assistant-job-h" className="lm-eyebrow m-0">
            Its job · the skill{" "}
            <button
              type="button"
              onClick={() => setSkillOpen(true)}
              title="Opens SKILL.md, read-only"
              data-testid="assistant-skill-link"
              className="font-mono text-[13px] normal-case tracking-normal text-[var(--accent)] underline underline-offset-2 hover:opacity-80"
            >
              /{view.skill}
            </button>
          </h2>
          <LaterButton label="Edit" ariaLabel="Edit the skill" testId="assistant-skill-edit" />
        </div>
        <ControlHint id={view.id} />
      </div>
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
