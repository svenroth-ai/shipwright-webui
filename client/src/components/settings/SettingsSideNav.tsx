/*
 * SettingsSideNav — the tablet and desktop Settings list: the same sections as
 * the phone's list (settingsSections), as a side navigation beside the chosen
 * card (FR-01.38). The active row is marked with aria-current. Rows replace the
 * history entry, like tabs: Back leaves Settings instead of stepping through sections.
 */
import { Link } from "react-router-dom";

import type { LucideIcon } from "lucide-react";

export interface SettingsNavSection<Id extends string = string> {
  id: Id;
  label: string;
  icon: LucideIcon;
}

export function SettingsSideNav<Id extends string>({ sections, activeId, destination, state }: { sections: SettingsNavSection<Id>[]; activeId: Id | undefined; destination?: (id: Id) => string; state?: unknown }) {
  return (
    <nav aria-label="Settings groups" className="settings-side-nav" data-testid="settings-side-nav">
      <ul className="card">
        {sections.map((s) => {
          const Icon = s.icon;
          const active = s.id === activeId;
          return (
            <li key={s.id}>
              <Link
                to={destination?.(s.id) ?? `/settings/${s.id}`}
                replace
                state={state}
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
