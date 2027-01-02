/*
 * The second line of each row in the phone's Settings list: what is currently
 * set, read through the same queries the cards use. A summary that is not known
 * yet (loading, failed) is left out rather than guessed.
 */
import { useQueries } from "@tanstack/react-query";

import { actionsQueryOptions } from "../../hooks/useProjectActions";
import { useReminderMail } from "../../hooks/useReminderMail";
import { useSettings } from "../../hooks/useSettings";
import { useStackProfiles } from "../../hooks/useStackProfiles";
import { useTaskStates } from "../../hooks/useTaskStates";
import { CLAUDE_DEFAULT_LABEL, modelLabel } from "../../lib/chatModelNames";
import { getAppearancePref } from "../../lib/terminalPrefs";
import type { Project } from "../../types";
import { isGpuAccelerationEnabled } from "../terminal/terminal-renderer";
import type { SettingsSectionId } from "./settingsSections";

const MAIL_FORMAT = { item: "per item", summary: "daily summary", both: "items and summary" } as const;
const APPEARANCE = { auto: "Auto", system: "System", dark: "Dark", light: "Light" } as const;
const RUNTIMES = { both: "Claude and Codex", claude_only: "Claude only", codex_only: "Codex only" } as const;

export function useSettingsSummaries(
  projects: Project[],
  standaloneView: boolean,
): Partial<Record<SettingsSectionId, string>> {
  const mail = useReminderMail().data?.settings;
  const states = useTaskStates().data;
  const settings = useSettings().data;
  const profiles = useStackProfiles(null, !standaloneView).data;
  const real = projects.filter((p) => !p.synthesized && p.path);
  const actions = useQueries({ queries: real.map((p) => actionsQueryOptions(p.id)) });

  const out: Partial<Record<SettingsSectionId, string>> = {
    terminal: `GPU ${isGpuAccelerationEnabled() ? "on" : "off"}${settings ? ` · Opens as ${settings.taskView === "chat" ? "Chat" : "Terminal"}` : ""}`,
    claude: `${settings?.defaultModel ? `${modelLabel(settings.defaultModel)} · ` : settings ? `${CLAUDE_DEFAULT_LABEL} · ` : ""}Appearance ${APPEARANCE[getAppearancePref()]}`,
    leadwright: "Setup and organisation",
    "install-app": "Add Shipwright to your Home Screen",
    "standalone-view": standaloneView ? "On: Triage and Ship's Log hidden" : "Off",
  };
  if (mail) out["reminder-mail"] = mail.enabled ? `On · ${MAIL_FORMAT[mail.format]}` : "Off";
  if (states) out["task-states"] = `${states.filter((s) => !s.builtin).length} of your own`;
  if (settings) {
    out.clients = RUNTIMES[settings.codexAvailability ?? "both"];
    out.codex = settings.codexIntegrationMode === "codextender" ? "Codextender" : settings.codexDefaultModel || "Codex's default";
  }
  if (profiles?.status === "ok") {
    const count = (source: string) => profiles.report.profiles.filter((p) => p.source === source).length;
    out["stack-profiles"] = `${count("bundled")} built-in · ${count("user")} yours`;
  }
  if (real.length === 0) out.actions = "No projects yet";
  else if (actions.every((q) => q.data)) {
    const custom = actions.filter((q) => q.data?.fromUser).length;
    out.actions = custom ? `${custom} custom · ${real.length - custom} bundled` : "All on the bundled default";
  }
  return out;
}
