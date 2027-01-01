/*
 * Claude preferences card (Settings page, Clients group): what applies to Claude alone — the chat rows
 * (Remote Control, default model, start mode) and the terminal Appearance selector (light/dark, FR-01.44),
 * which mirrors the theme picked in Claude Code. The section's name stands on the page above the card.
 * Appearance persists client-side (per-browser); a running terminal re-themes live.
 */

import { useState } from "react";
import {
  getAppearancePref,
  setAppearancePref,
} from "../../lib/terminalPrefs";
import type { AppearancePref } from "../../lib/terminalAppearance";
import { settingsCardStyle } from "./settingsCardStyle";
import { ClaudeChatSettingRows } from "./TaskViewSettingRows";

const APPEARANCE_OPTIONS: Array<{ value: AppearancePref; label: string }> = [
  { value: "auto", label: "Auto — match Claude Code" },
  { value: "system", label: "System (follow OS)" },
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

function AppearanceRow() {
  const [appearance, setAppearanceState] = useState<AppearancePref>(() =>
    getAppearancePref(),
  );
  const changeAppearance = (next: AppearancePref): void => {
    // Persist + emit the same-tab change event so an already-open terminal
    // re-themes live (FR-01.44) with no remount.
    setAppearancePref(next);
    setAppearanceState(next);
  };

  return (
    <label
      className="flex flex-col gap-[6px] settings-row--inline"
      data-testid="settings-terminal-appearance"
    >
      <span
        className="font-medium settings-label"
        style={{ fontSize: "14px", color: "var(--color-text)" }}
      >
        Appearance
      </span>
      <span style={{ fontSize: "13px", color: "var(--color-muted)" }} data-settings-help="settings-terminal-appearance-select">
        Light/dark theme of the terminal and of the chat. <strong>Auto</strong> mirrors the theme
        you picked in Claude Code (<code>/theme</code>) — so a light Claude
        theme renders on a light terminal instead of black-on-black. Applies
        to an open terminal or chat immediately.
      </span>
      <select
        value={appearance}
        onChange={(e) => changeAppearance(e.target.value as AppearancePref)}
        data-testid="settings-terminal-appearance-select"
        className="settings-ctl"
        style={{
          marginTop: "2px",
          alignSelf: "flex-start",
          minWidth: "220px",
          fontSize: "14px",
          padding: "6px 8px",
          color: "var(--color-text)",
          background: "var(--color-surface)",
          border: "1px solid var(--field-line)",
          borderRadius: "var(--radius-input, 6px)",
        }}
      >
        {APPEARANCE_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ClaudeSettingsCard() {
  return (
    <section className="settings-card flex flex-col gap-2" style={settingsCardStyle} data-testid="settings-claude">
      <div className="settings-surface">
        <ClaudeChatSettingRows />
        <AppearanceRow />
      </div>
    </section>
  );
}
