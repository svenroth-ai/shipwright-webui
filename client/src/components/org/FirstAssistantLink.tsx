/*
 * FirstAssistantLink — the only Leadwright control shown while Leadwright's
 * state file is absent (assistant-sessions WU 9A, carried over from WU B2):
 * Leadwright treats a missing leadwright.json as an empty store and creates
 * it on the first `state create`, so an installed Leadwright with no
 * assistant yet must still be able to create one. The server asks the
 * configured CLI (`leadwright contract`); only a contract-version-1 answer
 * (`cli_ready`) shows the link. While it asks, a pending line shows.
 * Render it only where presence is "absent" (never for a broken file).
 */
import { Link } from "react-router-dom";

import { useCreateAvailability } from "../wizard/AssistantWizard/useAssistantWizardQueries";

export function FirstAssistantLink() {
  const availability = useCreateAvailability(true);
  if (availability.isPending) {
    return (
      <p role="status" data-testid="org-first-assistant-pending" style={{ fontSize: 13, color: "var(--color-muted)" }}>
        Checking whether Leadwright is installed…
      </p>
    );
  }
  if (availability.data?.availability !== "cli_ready") return null;
  return (
    <div className="org-row">
      <p className="org-row-main">Create a watcher to learn how you work, or start with a skill for your first assistant.</p>
      <Link to="/org/new-lead" state={{ from: "/org" }} data-testid="org-first-assistant-link" className="btn-primary">
        Create the first assistant
      </Link>
    </div>
  );
}
