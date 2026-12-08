/*
 * MorePage — the phone's "More" tab: every destination the tab bar has no slot
 * for (FR-01.38). Reachable at any width, linked from the phone only. The band
 * on top names the app and the versions Diagnostics reports.
 */
import { Activity, Search, Settings, Users } from "lucide-react";

import { NavList, type NavListItem } from "../components/common/NavList";
import { PageHead } from "../components/common/PageHead";
import { useNavEligibility } from "../components/shell/useNavEligibility";
import { useDiagnostics } from "../hooks/useDiagnostics";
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

  const workspace: NavListItem[] = [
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
          <NavList items={[{ id: "search", label: "Search and commands", icon: Search, onClick: openCommandPalette }]} />
        </div>
      </div>
    </div>
  );
}
