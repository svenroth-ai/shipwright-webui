/*
 * SettingsPhoneList — the phone's first Settings screen: one row per card, each
 * opening that card on its own page (FR-01.38).
 */
import type { Project } from "../../types";
import { NavList } from "../common/NavList";
import { visibleSettingsSections } from "./settingsSections";
import { useSettingsSummaries } from "./useSettingsSummaries";

export function SettingsPhoneList({ projects, standaloneView }: { projects: Project[]; standaloneView: boolean }) {
  const summaries = useSettingsSummaries(projects, standaloneView);
  return (
    <NavList
      label="Settings groups"
      items={visibleSettingsSections(standaloneView).map((s) => ({
        id: s.id,
        label: s.label,
        icon: s.icon,
        meta: summaries[s.id],
        to: `/settings/${s.id}`,
        state: { from: "/settings" },
      }))}
    />
  );
}
