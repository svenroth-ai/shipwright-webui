/*
 * AssistantWizardPage — the route host for /org/new-lead (assistant-sessions
 * WU 9A; route path kept so existing links stay valid).
 *
 * Presence-gated (WU B1): the wizard renders when leadwright.json is present.
 * The ONE exception is the first assistant: with the file absent, the server
 * asks the configured Leadwright CLI (`leadwright contract`); when it answers
 * contract version 1 the wizard renders too, because the first `state create`
 * makes the file. That check shows its pending state. A broken file shows its
 * error, never the wizard and never "not set up" (broken is not absent).
 *
 * Mobile app (FR-01.38): the shared title bar with a back arrow to the Org
 * page, and the wizard in an Org panel (org-panels.css).
 */
import { useSearchParams } from "react-router-dom";
import { CreatorDraftChooser } from "./CreatorDraftChooser";
import { useEffect, useState, type ReactNode } from "react";

import { PageHead } from "../../common/PageHead";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { useOrgChartPresence } from "../../../hooks/useOrgChartPresence";
import { LeadwrightNotSetUp } from "../../org/LeadwrightNotSetUp";
import { AssistantWizard } from "./AssistantWizard";
import { useCreateAvailability } from "./useAssistantWizardQueries";
import "../IntentWizard/intent-wizard.css";
import "../IntentWizard/intent-wizard-panels.css";
import "../IntentWizard/flightplan-mobile.css";
import { useWidthClass } from "../../../hooks/useWidthClass";

function Frame({ children, watcher = false }: { children: ReactNode; watcher?: boolean }) {
  const phone = useWidthClass() === "compact";
  return (
    <div className="assistant-wizard-page flex h-full flex-col">
      <PageHead title={watcher ? "New assistant / Watcher" : "New assistant"} testId="assistant-wizard-header" back={phone ? { to: "/org", label: "Back to Org" } : undefined} />
      <div className="org-ground flex-1 overflow-y-auto">
        <div className="page-container org-stack w-full">{children}</div>
      </div>
    </div>
  );
}

function WizardPanel({ children, watcher }: { children: ReactNode; watcher: boolean }) {
  return (
    <Frame watcher={watcher}>
      <div className="org-panel">{children}</div>
    </Frame>
  );
}

export default function AssistantWizardPage() {
  const [params]=useSearchParams();
  const draft=params.get("draft");
  const draftId=draft && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(draft) ? draft : undefined;
  const presence = useOrgChartPresence();
  const availability = useCreateAvailability(presence === "absent");
  const first = presence === "absent" && availability.data?.availability === "cli_ready";
  const [admitted, setAdmitted] = useState(false);
  const [watcher, setWatcher] = useState(false);
  useEffect(() => { if (first || presence === "present") setAdmitted(true); }, [first, presence]);
  // The first successful save refetches the old 404. Keep its mutation and confirmation mounted during that fetch.
  if (presence === "present" || first || (presence === "loading" && admitted)) {
    return (
      <WizardPanel watcher={watcher}>
        {!draftId && !params.has("legacy") && <CreatorDraftChooser/>}
        <AssistantWizard key={draftId??"legacy"} draftId={draftId} resumeLegacy={params.has("legacy")} firstAssistant={first || presence === "loading"} onWatcherMode={setWatcher} />
      </WizardPanel>
    );
  }
  return (
    <Frame>
      <div className="org-note" data-testid="lead-setup-gate">
        {presence === "loading" ? <span>Loading…</span> : null}
        {presence === "absent" && availability.isPending ? (
          <span role="status" data-testid="lead-setup-cli-pending">
            Checking whether Leadwright can create the first assistant…
          </span>
        ) : null}
        {presence === "absent" && availability.isError ? (
          <span role="alert" data-testid="lead-setup-cli-error">
            Could not ask the server whether Leadwright is installed.{" "}
            <button type="button" className="ax-btn2" onClick={() => void availability.refetch()}>
              Ask again
            </button>
          </span>
        ) : null}
        {presence === "absent" && availability.isSuccess && availability.data.availability !== "broken" ? (
          <LeadwrightNotSetUp testId="lead-setup-not-installed" subject="your organization" />
        ) : null}
        {presence === "broken" || availability.data?.availability === "broken" ? <LeadSetupBrokenState /> : null}
      </div>
    </Frame>
  );
}

function LeadSetupBrokenState() {
  const { error } = useOrgChart();
  return (
    <p data-testid="lead-setup-broken" role="alert" style={{ fontSize: 13, color: "var(--color-error)" }}>
      Couldn&apos;t load your organization: {error instanceof Error ? error.message : "Leadwright's state file cannot be read"}
    </p>
  );
}
