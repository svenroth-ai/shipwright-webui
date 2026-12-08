/*
 * The cards of the Settings page in their desktop order, with the name and icon
 * the phone list shows for each. The id is the phone's address segment
 * (`/settings/<id>`).
 */
import { Bot, EyeOff, Layers, ListChecks, Mail, SlidersHorizontal, SquareTerminal, type LucideIcon } from "lucide-react";

export type SettingsSectionId =
  | "reminder-mail"
  | "task-states"
  | "terminal"
  | "standalone-view"
  | "codex"
  | "stack-profiles"
  | "actions";

export const SETTINGS_SECTIONS: ReadonlyArray<{ id: SettingsSectionId; label: string; icon: LucideIcon }> = [
  { id: "reminder-mail", label: "Reminder mail", icon: Mail },
  { id: "task-states", label: "Task states", icon: ListChecks },
  { id: "terminal", label: "Terminal", icon: SquareTerminal },
  { id: "standalone-view", label: "Standalone view", icon: EyeOff },
  { id: "codex", label: "Codex", icon: Bot },
  { id: "stack-profiles", label: "Stack profiles", icon: Layers },
  { id: "actions", label: "Configure actions", icon: SlidersHorizontal },
];

/** Stack profiles is a Shipwright surface: the standalone view hides it. */
export function visibleSettingsSections(standaloneView: boolean) {
  return SETTINGS_SECTIONS.filter((s) => !(standaloneView && s.id === "stack-profiles"));
}
