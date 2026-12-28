/*
 * The cards of the Settings page in their desktop order, with the name and icon
 * the phone list shows for each. The id is the phone's address segment
 * (`/settings/<id>`).
 */
import { Bot, Cpu, Layers, Mail, Mic, Monitor, SlidersHorizontal, Smartphone, Tag, Terminal, type LucideIcon } from "lucide-react";

export type SettingsSectionId =
  | "reminder-mail"
  | "task-states"
  | "terminal"
  | "standalone-view"
  | "codex"
  | "stack-profiles"
  | "actions"
  | "dictation"
  | "leadwright"
  | "install-app";

export const SETTINGS_SECTIONS: ReadonlyArray<{ id: SettingsSectionId; label: string; icon: LucideIcon }> = [
  { id: "reminder-mail", label: "Reminder mail", icon: Mail },
  { id: "task-states", label: "Task states", icon: Tag },
  { id: "terminal", label: "Terminal", icon: Terminal },
  { id: "standalone-view", label: "Standalone view", icon: Monitor },
  { id: "codex", label: "Codex", icon: Cpu },
  { id: "stack-profiles", label: "Stack profiles", icon: Layers },
  { id: "actions", label: "Configure actions", icon: SlidersHorizontal },
  { id: "dictation", label: "Dictation", icon: Mic },
  { id: "leadwright", label: "Leadwright", icon: Bot },
  { id: "install-app", label: "Install as app", icon: Smartphone },
];

/**
 * Stack profiles is a Shipwright surface: the standalone view hides it. "Install as app" is only there where the
 * browser can install the app and it is not already installed.
 */
export function visibleSettingsSections(standaloneView: boolean, installable = false) {
  return SETTINGS_SECTIONS.filter(
    (s) => !(standaloneView && s.id === "stack-profiles") && !(s.id === "install-app" && !installable),
  );
}
