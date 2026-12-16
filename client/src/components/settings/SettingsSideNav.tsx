/*
 * SettingsSideNav — the tablet and desktop Settings list: the same sections as
 * the phone's list (settingsSections), as a side navigation beside the chosen
 * card (FR-01.38). The active row is marked with aria-current. Rows replace the
 * history entry, like tabs: Back leaves Settings instead of stepping through sections.
 */
import { Link } from "react-router-dom";

import { type SettingsSectionId, visibleSettingsSections } from "./settingsSections";

type Section = ReturnType<typeof visibleSettingsSections>[number];

export function SettingsSideNav({ sections, activeId }: { sections: Section[]; activeId: SettingsSectionId | undefined }) {
  return (
    <nav aria-label="Settings groups" className="settings-side-nav" data-testid="settings-side-nav">
      <ul className="card">
        {sections.map((s) => {
          const Icon = s.icon;
          const active = s.id === activeId;
          return (
            <li key={s.id}>
              <Link
                to={`/settings/${s.id}`}
                replace
                className="settings-side-row"
                aria-current={active ? "page" : undefined}
                data-testid={`settings-nav-${s.id}`}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{s.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
