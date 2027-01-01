/*
 * SettingsPhoneList — the phone's first Settings screen: one row per card, each
 * opening that card on its own page (FR-01.38), one list per group under its heading.
 */
import { Fragment } from "react";
import type { Project } from "../../types";
import { NavList } from "../common/NavList";
import { useInstallMode } from "../../lib/installApp";
import { SETTINGS_GROUPS, visibleSettingsSections } from "./settingsSections";
import { useSettingsSummaries } from "./useSettingsSummaries";

export function SettingsPhoneList({ projects, standaloneView }: { projects: Project[]; standaloneView: boolean }) {
  const summaries = useSettingsSummaries(projects, standaloneView);
  const mode = useInstallMode();
  const sections = visibleSettingsSections(standaloneView, mode === "prompt" || mode === "steps");
  return (
    <>
      {SETTINGS_GROUPS.map((group) => (
        <Fragment key={group.id}>
          <h2 className="more-group">{group.label}</h2>
          <NavList
            label={group.label}
            items={sections.filter((s) => s.group === group.id).map((s) => ({
              id: s.id,
              label: s.label,
              icon: s.icon,
              meta: summaries[s.id],
              to: `/settings/${s.id}`,
              state: { from: "/settings" },
            }))}
          />
        </Fragment>
      ))}
    </>
  );
}
