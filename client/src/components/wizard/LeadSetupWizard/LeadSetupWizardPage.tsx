/*
 * LeadSetupWizardPage — the route host for /org/new-lead (W14). Reuses
 * IntentWizard's CSS files for the shared `.wz`/`wz-*` idiom rather than
 * duplicating them.
 *
 * Presence-gated (assistant-sessions WU B1): the wizard renders only when
 * Leadwright is present (`useOrgChartPresence()`, keyed on leadwright.json).
 * A direct visit while Leadwright is absent shows only the "not set up"
 * state, the same one /org shows; a broken read shows its error — never the
 * wizard, and never the "not set up" text (broken is not absent).
 */
import { LeadSetupWizard } from "./LeadSetupWizard";
import { useOrgChartPresence } from "../../../hooks/useOrgChartPresence";
import { useOrgChart } from "../../../hooks/useOrgChart";
import "../IntentWizard/intent-wizard.css";
import "../IntentWizard/intent-wizard-panels.css";
import "../IntentWizard/flightplan-mobile.css";

export default function LeadSetupWizardPage() {
  const presence = useOrgChartPresence();
  if (presence === "present") return <LeadSetupWizard />;
  return (
    <div className="page-container w-full" data-testid="lead-setup-gate" style={{ padding: "32px 0" }}>
      {presence === "loading" && <span style={{ color: "var(--color-muted)", fontSize: 13 }}>Loading…</span>}
      {presence === "absent" && (
        <p data-testid="lead-setup-not-installed" style={{ fontSize: 13, color: "var(--color-muted)" }}>
          No AI leads are set up yet — install <code>leadwright</code> to see your organization here.
        </p>
      )}
      {presence === "broken" && <LeadSetupBrokenState />}
    </div>
  );
}

function LeadSetupBrokenState() {
  const { error } = useOrgChart();
  return (
    <p data-testid="lead-setup-broken" role="alert" style={{ fontSize: 13, color: "var(--color-error)" }}>
      Couldn't load your organization: {error instanceof Error ? error.message : "unknown error"}
    </p>
  );
}
