/*
 * MorePage — the phone's "More" tab: every destination the tab bar has no slot
 * for (FR-01.38). Reachable at any width, linked from the phone only.
 */
import { Activity, ChevronRight, Search, Settings, Users } from "lucide-react";
import { Link } from "react-router-dom";

import { PageHead } from "../components/common/PageHead";
import { useNavEligibility } from "../components/shell/useNavEligibility";
import { openCommandPalette } from "../lib/paletteBus";

export default function MorePage() {
  const { showOrg } = useNavEligibility();
  const links = [
    ...(showOrg ? [{ to: "/org", label: "Org", icon: Users }] : []),
    { to: "/diagnostics", label: "Diagnostics", icon: Activity },
    { to: "/settings", label: "Settings", icon: Settings },
  ];

  return (
    <div className="flex h-full flex-col" data-testid="more-page">
      <PageHead title="More" testId="more-header" />
      <div className="sb-on-dark flex-1 overflow-y-auto pt-4 pb-6">
        <div className="page-container">
          <ul className="card more-list">
            {links.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <Link to={to} className="more-row">
                  <Icon size={20} aria-hidden="true" />
                  <span>{label}</span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
            <li>
              <button type="button" className="more-row" onClick={openCommandPalette}>
                <Search size={20} aria-hidden="true" />
                <span>Search and commands</span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
