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
 */
import { useOrgChart } from "../../../hooks/useOrgChart";
import { useOrgChartPresence } from "../../../hooks/useOrgChartPresence";
import { LeadwrightNotSetUp } from "../../org/LeadwrightNotSetUp";
import { AssistantWizard } from "./AssistantWizard";
import { useCreateAvailability } from "./useAssistantWizardQueries";
import "../IntentWizard/intent-wizard.css";
import "../IntentWizard/intent-wizard-panels.css";
import "../IntentWizard/flightplan-mobile.css";

const muted = { color: "var(--color-muted)", fontSize: 13 } as const;

export default function AssistantWizardPage() {
  const presence = useOrgChartPresence();
  const availability = useCreateAvailability(presence === "absent");
  if (presence === "present") return <AssistantWizard />;
  if (presence === "absent" && availability.data?.availability === "cli_ready") return <AssistantWizard firstAssistant />;
  return (
    <div className="page-container w-full" data-testid="lead-setup-gate" style={{ padding: "32px 0" }}>
      {presence === "loading" ? <span style={muted}>Loading…</span> : null}
      {presence === "absent" && availability.isPending ? (
        <span style={muted} role="status" data-testid="lead-setup-cli-pending">
          Checking whether Leadwright can create the first assistant…
        </span>
      ) : null}
      {presence === "absent" && availability.isError ? (
        <span style={muted} role="alert" data-testid="lead-setup-cli-error">
          Could not ask the server whether Leadwright is installed.{" "}
          <button type="button" style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 600, textDecoration: "underline", cursor: "pointer" }} onClick={() => void availability.refetch()}>
            Ask again
          </button>
        </span>
      ) : null}
      {presence === "absent" && availability.isSuccess && availability.data.availability !== "broken" ? (
        <LeadwrightNotSetUp testId="lead-setup-not-installed" subject="your organization" />
      ) : null}
      {presence === "broken" || availability.data?.availability === "broken" ? <LeadSetupBrokenState /> : null}
    </div>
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
