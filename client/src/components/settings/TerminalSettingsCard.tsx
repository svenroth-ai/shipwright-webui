/*
 * Terminal preferences card (Settings page).
 *
 * Surfaces "Open tasks as" and the
 * GPU-acceleration toggle (iterate-2026-07-24); the Appearance selector is on
 * the Claude card (ClaudeSettingsCard.tsx). The former copy-on-selection
 * toggle was removed in iterate-2026-07-07-terminal-osc52-clipboard when OSC 52
 * became the sole terminal copy path (Claude copies its own selection; the
 * WebUI relays it). The GPU choice persists client-side (per-browser).
 *
 * The GPU toggle is the VS Code `terminal.integrated.gpuAcceleration` analogue.
 * It is OFF by default: the WebGL glyph texture atlas is the root cause of the
 * long-running "smear"/wrong-letter class, and `term.refresh` provably cannot
 * heal it (see terminal-renderer.ts). Unlike Appearance it CANNOT apply live —
 * the renderer is chosen when the xterm instance is constructed — so the copy
 * says "next time you open a terminal" rather than pretending otherwise.
 */

import { useState } from "react";
import { useWidthClass } from "../../hooks/useWidthClass";
import {
  isGpuAccelerationEnabled,
  isRendererOverriddenByQuery,
  setGpuAccelerationEnabled,
} from "../terminal/terminal-renderer";
import { settingsCardStyle } from "./settingsCardStyle";
import { TaskViewSettingRows } from "./TaskViewSettingRows";

export function TerminalSettingsCard() {
  // Seeded from the STORED preference, not the effective renderer: a
  // `?terminalRenderer=` URL override must not make this control display (and
  // then mis-report) a value it does not own. When such an override is active
  // we say so below rather than pretend the checkbox is in charge.
  const [gpuEnabled, setGpuEnabledState] = useState<boolean>(() =>
    isGpuAccelerationEnabled(),
  );
  const [queryOverride] = useState<boolean>(() => isRendererOverriddenByQuery());
  const phone = useWidthClass() === "compact";

  const changeGpu = (next: boolean): void => {
    // No live event on purpose: the renderer is fixed at xterm construction,
    // so an open terminal keeps its current renderer until it is rebuilt.
    setGpuAccelerationEnabled(next);
    setGpuEnabledState(next);
  };

  const gpuTitle = { fontSize: "14px", color: "var(--color-text)" } as const;
  const gpuBox = (
    <input
      id="settings-terminal-gpu-box"
      type="checkbox"
      className="sw-switch"
      aria-describedby={phone ? "settings-terminal-gpu-help" : undefined}
      checked={gpuEnabled}
      onChange={(e) => changeGpu(e.target.checked)}
      data-testid="settings-terminal-gpu-checkbox"
    />
  );
  const gpuSwitch = (
    <label key="switch" className="sw-switch-row flex items-center gap-2 font-medium" style={gpuTitle}>
      {gpuBox}
      Use GPU acceleration
    </label>
  );
  // Wide: a second label, so a click on the help ticks the box. Phone: a plain
  // description, so touching the text to scroll never flips the setting.
  const HelpTag = phone ? "span" : "label";
  const gpuHelp = (
    <HelpTag
      key="help"
      id="settings-terminal-gpu-help"
      htmlFor={phone ? undefined : "settings-terminal-gpu-box"}
      style={{ fontSize: "13px", color: "var(--color-muted)" }}
      data-settings-help="settings-terminal-gpu-checkbox"
    >
      Off by default. GPU drawing is faster on very fast output, but its
      glyph cache can corrupt — the cause of the terminal showing wrong or
      smeared letters. Leave this off unless you specifically want the
      speed. <strong>Applies the next time you open a terminal.</strong>
      {queryOverride ? (
        <>
          {" "}
          <strong data-testid="settings-terminal-gpu-override-note">
            A <code>?terminalRenderer=</code> link is currently overriding
            this setting — remove it from the address bar for this checkbox
            to take effect.
          </strong>
        </>
      ) : null}
    </HelpTag>
  );

  return (
    <section
      className="settings-card flex flex-col gap-2"
      style={settingsCardStyle}
      data-testid="settings-terminal"
    >
      <h2
        className="font-semibold"
        style={{ fontSize: "15px", color: "var(--color-text)", margin: 0 }}
      >
        Terminal
      </h2>
      <div className="settings-surface">
        <TaskViewSettingRows />

        <div
          className="flex flex-col gap-[6px]"
          data-testid="settings-terminal-gpu"
        >
          {/* Wide: tick box, then its help. Phone: title, help, the switch below. */}
          {phone ? (
            <>
              <label htmlFor="settings-terminal-gpu-box" className="font-medium" style={gpuTitle}>Use GPU acceleration</label>
              {gpuHelp}
              <label className="sw-switch-row">{gpuBox}</label>
            </>
          ) : (
            [gpuSwitch, gpuHelp]
          )}
        </div>
      </div>
    </section>
  );
}
