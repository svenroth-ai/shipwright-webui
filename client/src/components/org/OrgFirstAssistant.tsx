import { ArrowRight, BookOpen, Eye } from "lucide-react";
import { Link } from "react-router-dom";

import { useCreateAvailability } from "../wizard/AssistantWizard/useAssistantWizardQueries";
import { PrincipalEditorButton } from "./PrincipalEditor";

export function OrgFirstAssistant({ onOrganizationChanged }: { onOrganizationChanged?: () => void }) {
  const availability = useCreateAvailability(true, true);
  const checking = availability.isPending || availability.isFetching;
  const canCreate = !checking && availability.isSuccess && availability.data.availability === "cli_ready";

  return (
    <section className="org-card org-first-assistant" aria-labelledby="org-first-assistant-title" data-testid="org-first-assistant-panel">
      <h2 id="org-first-assistant-title" className="display">{canCreate ? "Create your first assistant" : "Leadwright setup"}</h2>
      {canCreate && <>
      <p className="org-muted mt-2">Start with one task you’d like help with.</p>
      <ul className="org-first-assistant-choices">
        <li>
          <Eye size={20} aria-hidden="true" />
          <div>
            <p className="font-semibold">Let it learn by watching</p>
            <p className="org-muted">Choose sessions or projects to observe. Later, turn what it learns into a skill.</p>
          </div>
        </li>
        <li>
          <BookOpen size={20} aria-hidden="true" />
          <div>
            <p className="font-semibold">Give it a skill</p>
            <p className="org-muted">Describe a new skill or choose one you already use.</p>
          </div>
        </li>
      </ul>
      </>}
      {checking && (
        <p role="status" data-testid="org-first-assistant-pending" className="org-muted">
          Checking whether Leadwright is installed…
        </p>
      )}
      {canCreate && (
        <Link to="/org/new-lead" state={{ from: "/org" }} data-testid="org-first-assistant-link" className="btn-primary">
          Create assistant <ArrowRight size={16} aria-hidden="true" />
        </Link>
      )}
      {!checking && !canCreate && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="org-muted" role="status">{availability.data?.availability === "present"
            ? "The organization is already set up. Check again to load it."
            : "Assistant creation is unavailable. Check Leadwright and try again."}</p>
          <button type="button" className="btn-outline btn-row-level" disabled={availability.isFetching}
            onClick={() => { onOrganizationChanged?.(); void availability.refetch(); }}>Check again</button>
        </div>
      )}
      <section aria-labelledby="org-first-assistant-profile" className="org-first-assistant-profile">
        <h3 id="org-first-assistant-profile" className="heading">Shared profile <span className="org-meta font-normal">(optional)</span></h3>
        <p className="org-muted mt-1 mb-3">Set preferences for all assistants, like your language and writing style. You can do this later.</p>
        <PrincipalEditorButton afterSetup />
      </section>
    </section>
  );
}
