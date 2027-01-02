/*
 * The cards of the Settings page in their desktop order, with the name and icon
 * the phone list shows for each. The id is the phone's address segment
 * (`/settings/<id>`).
 *
 * Every card belongs to a group: "General", or "Clients" with one section per
 * client. A further client is one more entry here (`client: true`) and its card.
 */
import { Bot, Boxes, Cpu, Layers, Mail, Mic, Monitor, SlidersHorizontal, Smartphone, Sparkles, Tag, Terminal, type LucideIcon } from "lucide-react";

export type SettingsSectionId =
  | "reminder-mail"
  | "task-states"
  | "terminal"
  | "standalone-view"
  | "stack-profiles"
  | "actions"
  | "dictation"
  | "leadwright"
  | "install-app"
  | "clients"
  | "claude"
  | "codex";

export type SettingsGroupId = "general" | "clients";
export const SETTINGS_GROUPS: ReadonlyArray<{ id: SettingsGroupId; label: string }> = [
  { id: "general", label: "General" },
  { id: "clients", label: "Clients" },
];

export interface SettingsSection {
  id: SettingsSectionId;
  label: string;
  icon: LucideIcon;
  group: SettingsGroupId;
  /** A section of one client: its name stands on the page, above its card. */
  client?: boolean;
}

export const SETTINGS_SECTIONS: ReadonlyArray<SettingsSection> = [
  { id: "reminder-mail", label: "Reminder mail", icon: Mail, group: "general" },
  { id: "task-states", label: "Task states", icon: Tag, group: "general" },
  { id: "terminal", label: "Terminal", icon: Terminal, group: "general" },
  { id: "standalone-view", label: "Standalone view", icon: Monitor, group: "general" },
  { id: "stack-profiles", label: "Stack profiles", icon: Layers, group: "general" },
  { id: "actions", label: "Configure actions", icon: SlidersHorizontal, group: "general" },
  { id: "dictation", label: "Dictation", icon: Mic, group: "general" },
  { id: "leadwright", label: "Leadwright", icon: Bot, group: "general" },
  { id: "install-app", label: "Install as app", icon: Smartphone, group: "general" },
  { id: "clients", label: "Clients", icon: Boxes, group: "clients" },
  { id: "claude", label: "Claude", icon: Sparkles, group: "clients", client: true },
  { id: "codex", label: "Codex", icon: Cpu, group: "clients", client: true },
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
