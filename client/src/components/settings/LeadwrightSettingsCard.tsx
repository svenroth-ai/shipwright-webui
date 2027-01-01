import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ORG_CHART_QUERY_KEY } from "../../hooks/useOrgChart";
import { useOrgChartPresence } from "../../hooks/useOrgChartPresence";
import { setupAccessHelp, setupFindingText, useOrgOnboardingStatus } from "../../hooks/useOrgOnboardingStatus";
import type { OnboardingView } from "../../lib/assistantWizardApi";
import { LearningModelSettingRow } from "./LearningModelSettingRow";
import { LeadwrightFolderAdditions } from "./LeadwrightFolderAdditions";
import { settingsCardStyle } from "./settingsCardStyle";

function setupCopy(status: OnboardingView) {
  if (status.setup === "ready") return {
    title: "Ready for the first assistant", message: "Open Org to create your first assistant.", action: "Open Org",
  };
  if (status.setup === "missing") return {
    title: "Organisation setup is needed",
    message: status.canSetup ? "Open Org to choose which folders to protect and which projects to offer."
      : setupAccessHelp,
    action: status.canSetup ? "Go to setup" : "Open Org",
  };
  const finding = status.findings[0] ?? "setup-unavailable";
  return {
    title: finding === "install-missing" ? "Leadwright installation unavailable" :
      finding === "setup-access-required" ? "Setup needs an operator connection" : "Setup could not be confirmed",
    message: setupFindingText(finding),
    action: "Open Org",
  };
}

export function LeadwrightSettingsCard({ active }: { active: boolean }) {
  const cache = useQueryClient();
  const [adding, setAdding] = useState(false);
  const presence = useOrgChartPresence(active);
  const status = useOrgOnboardingStatus(active && presence === "absent");
  const pending = presence === "loading" || (presence === "absent" && (status.isPending || status.isFetching));
  const refresh = presence === "broken"
    ? () => void cache.invalidateQueries({ queryKey: ORG_CHART_QUERY_KEY })
    : () => void status.refetch();
  const copy = presence === "present" ? {
    title: "Organisation available", message: "Open Org to view assistants and manage Leadwright.", action: "Open Org",
  } : presence === "broken" ? {
    title: "Organisation could not be loaded", message: "Check again or open Org for details.", action: "Open Org",
  } : status.isError || !status.data ? {
    title: "Setup status could not be checked", message: "Check the connection to Command Center and try again.", action: "Open Org",
  } : setupCopy(status.data);
  const canAdd = presence === "present" || (presence === "absent" && !status.isError && status.data?.setup === "ready");
  const error = presence === "broken" || (presence === "absent" && (status.isError || status.data?.setup === "blocked"));
  return (
    <section className="card settings-card flex flex-col gap-3" style={settingsCardStyle} data-testid="settings-leadwright">
      <h2 className="m-0 text-[15px] font-semibold text-[var(--ink)]">Leadwright</h2>
      <div className="settings-surface">
        {pending ? <p className="settings-intro text-sm" role="status">Checking Leadwright setup…</p> : <>
          <div role={error ? "alert" : "status"} data-settings-help="settings-leadwright-org">
            <p className="m-0 text-sm font-semibold">{copy.title}</p>
            <p className="mt-1 text-sm text-[var(--color-muted)]">{copy.message}</p>
          </div>
          <div className="settings-actions flex flex-wrap items-center gap-2">
            <Link className="btn-primary" to="/org" data-testid="settings-leadwright-org">{copy.action}</Link>
            {canAdd && <button className="btn-outline btn-row-level" type="button" aria-expanded={adding}
              onClick={() => setAdding(!adding)}>{adding ? "Close folder settings" : "Add skill and project folders"}</button>}
            {error && <button className="btn-outline btn-row-level" type="button" onClick={refresh}>Check again</button>}
          </div>
        </>}
      </div>
      {active && canAdd && !error && <div className="settings-surface"><LearningModelSettingRow /></div>}
      {active && canAdd && adding && <LeadwrightFolderAdditions />}
    </section>
  );
}
