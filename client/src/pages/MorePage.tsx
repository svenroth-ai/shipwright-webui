/*
 * MorePage — the phone's "More" tab: every destination the tab bar has no slot
 * for (FR-01.38). Reachable at any width, linked from the phone only. The band
 * on top names the app and the versions Diagnostics reports.
 */
import { Activity, Search, Settings, Smartphone, Users, FolderOpen } from "lucide-react";
import { useState } from "react";

import { InstallAppSheet } from "../components/common/InstallAppSheet";
import { NavList, type NavListItem } from "../components/common/NavList";
import { PageHead } from "../components/common/PageHead";
import { useNavEligibility } from "../components/shell/useNavEligibility";
import { useDiagnostics } from "../hooks/useDiagnostics";
import { promptInstall, useInstallMode } from "../lib/installApp";
import { openCommandPalette } from "../lib/paletteBus";
import type { DiagnosticsSnapshot } from "../lib/externalApi";

function versionLine(data: DiagnosticsSnapshot | undefined): string | null {
  if (!data) return null;
  const parts = [`WebUI ${data.app.version}`];
  if (data.shipwrightPlugin?.version) parts.push(`plugin ${data.shipwrightPlugin.version}`);
  const cli = data.claudeCli.parsed;
  if (cli) parts.push(`Claude CLI ${cli.major}.${cli.minor}.${cli.patch}`);
  return parts.join(" · ");
}

export default function MorePage() {
  const { showOrg } = useNavEligibility();
  const { data } = useDiagnostics();
  const versions = versionLine(data);
  const outdated = data ? !data.claudeCli.supported : false;
  const from = { from: "/more" };
  const installMode = useInstallMode();
  const [stepsOpen, setStepsOpen] = useState(false);

  const workspace: NavListItem[] = [
    ...(showOrg ? [{ id: "projects", label: "Projects", icon: FolderOpen, to: "/projects", meta: "Your projects" }] : []),
    ...(showOrg ? [{ id: "org", label: "Org", icon: Users, to: "/org", meta: "Your assistants and what they did" }] : []),
    {
      id: "diagnostics",
      label: "Diagnostics",
      icon: Activity,
      to: "/diagnostics",
      state: from,
      meta: "Versions, Claude CLI, sessions",
      mark: outdated ? <span className="more-warn">1 warning</span> : undefined,
    },
    {
      id: "settings",
      label: "Settings",
      icon: Settings,
      to: "/settings",
      state: from,
      meta: "Reminder mail, task states, terminal, Codex and more",
    },
  ];

  // Hidden when the app is already installed or this browser cannot install it (unit pwa).
  const app: NavListItem[] = [
    { id: "search", label: "Search and commands", icon: Search, onClick: openCommandPalette },
    ...(installMode === "prompt" || installMode === "steps"
      ? [
          {
            id: "install",
            label: "Install as app",
            icon: Smartphone,
            meta: installMode === "steps" ? "Add Shipwright to your Home Screen" : "Install Shipwright on this device",
            onClick: () => (installMode === "steps" ? setStepsOpen(true) : void promptInstall()),
          },
        ]
      : []),
  ];

  return (
    <div className="flex h-full flex-col" data-testid="more-page">
      <PageHead title="More" testId="more-header" />
      <div className="sb-on-dark flex-1 overflow-y-auto pt-4 pb-6">
        <div className="page-container phone-gutter more-column">
          <div className="more-band" data-testid="more-band">
            <div className="more-brand">Shipwright Command Center</div>
            {versions && <div className="more-versions">{versions}</div>}
          </div>
          <h2 className="more-group">Workspace</h2>
          <NavList items={workspace} />
          <h2 className="more-group">App</h2>
          <NavList items={app} />
          <InstallAppSheet open={stepsOpen} onOpenChange={setStepsOpen} />
        </div>
      </div>
    </div>
  );
}
