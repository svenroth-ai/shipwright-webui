/*
 * SettingsSideNav — the tablet and desktop Settings list: the same sections as
 * the phone's list (settingsSections), as a side navigation beside the chosen
 * card (FR-01.38). The active row is marked with aria-current. Rows replace the
 * history entry, like tabs: Back leaves Settings instead of stepping through sections.
 * Sections that name a `group` are listed per group on one panel, its heading above the list.
 */
import { Fragment } from "react";
import { Link } from "react-router-dom";

import type { LucideIcon } from "lucide-react";

export interface SettingsNavSection<Id extends string = string> {
  id: Id;
  label: string;
  icon: LucideIcon;
  group?: string;
}

export function SettingsSideNav<Id extends string>({ sections, activeId, destination, state, groupLabels }: { sections: SettingsNavSection<Id>[]; activeId: Id | undefined; destination?: (id: Id) => string; state?: unknown; groupLabels?: Record<string, string> }) {
  const groups = [...new Set(sections.map((s) => s.group))];
  return (
    <nav aria-label="Settings groups" className="settings-side-nav" data-testid="settings-side-nav">
      {groups.map((group) => {
        const Wrap = group ? "div" : Fragment;
        return (
        <Wrap key={group ?? ""} {...(group ? { className: "settings-group-panel" } : {})}>
          {group && <h2 className="more-group" id={`settings-nav-group-${group}`}>{groupLabels?.[group] ?? group}</h2>}
          <ul className="card" aria-labelledby={group ? `settings-nav-group-${group}` : undefined}>
            {sections.filter((s) => s.group === group).map((s) => {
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
        </Wrap>
        );
      })}
    </nav>
  );
}
