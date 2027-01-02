/*
 * Clients card (Settings page, Clients group): which clients a task can use and which one a new task starts
 * with. Neither setting is one client's own, so they stand above the per-client sections.
 *
 * Server-backed (GET/PUT /api/settings), applied at once:
 *   - `runtimeDefault` seeds every task-creation surface's runtime toggle (only meaningful when
 *     `codexAvailability === "both"`), and triage promote reads it directly server-side.
 *   - `codexAvailability` — whether the per-task toggle renders at all.
 */

import { useEffect, useState } from "react";
import { useSettings, useSaveSettings } from "../../hooks/useSettings";
import { RUNTIME_OPTIONS, type RuntimeValue } from "../external/RuntimeToggle";
import { SegmentedControl } from "../common/SegmentedControl";
import type { GlobalSettings } from "../../types/settings";
import { selectStyle } from "./CodexSettingsCardFields";
import { settingsCardStyle } from "./settingsCardStyle";

type Availability = NonNullable<GlobalSettings["codexAvailability"]>;

export function ClientsSettingsFields({
  runtime,
  changeRuntime,
  availability,
  changeAvailability,
}: {
  runtime: RuntimeValue;
  changeRuntime: (next: RuntimeValue) => void;
  availability: Availability;
  changeAvailability: (next: Availability) => void;
}) {
  return (
    <>
      <div
        className="flex flex-col gap-[6px] settings-row--inline"
        data-testid="settings-codex-availability"
      >
        <span className="font-medium settings-label" style={{ fontSize: "14px", color: "var(--color-text)" }}>
          Which runtimes can a task use
        </span>
        <span style={{ fontSize: "13px", color: "var(--color-muted)" }} data-settings-help="settings-codex-availability-select">
          "Both" shows a Claude/Codex choice on every task. "Claude only"
          hides Codex everywhere. "Codex only" forces every new task onto
          Codex — useful when Claude's quota is exhausted and you don't want
          to flip the choice on every task by hand.
        </span>
        <select
          value={availability}
          onChange={(e) => changeAvailability(e.target.value as Availability)}
          aria-label="Which runtimes can a task use"
          data-testid="settings-codex-availability-select"
          className="settings-ctl"
          style={selectStyle}
        >
          <option value="both">Both — choose per task</option>
          <option value="claude_only">Claude only</option>
          <option value="codex_only">Codex only</option>
        </select>
      </div>

      <div
        className="flex flex-col gap-[6px] settings-row--stack"
        data-testid="settings-codex-runtime-default"
      >
        <span className="font-medium settings-label" style={{ fontSize: "14px", color: "var(--color-text)" }}>
          Default runtime for new tasks
        </span>
        <span style={{ fontSize: "13px", color: "var(--color-muted)" }} data-settings-help="runtime-toggle">
          Seeds every new task's Claude/Codex toggle — including triage
          promote, which has no toggle of its own. A task keeps whatever
          runtime it was created with; changing this never affects existing
          tasks. Only applies when both runtimes are available above.
        </span>
        <div className="settings-seg" style={{ marginTop: "2px" }}>
          {availability === "both" && (
            <SegmentedControl label="Runtime" testId="runtime-toggle" options={RUNTIME_OPTIONS} value={runtime} onChange={changeRuntime} manual />
          )}
        </div>
      </div>
    </>
  );
}

export function ClientsSettingsCard() {
  const { data: settings } = useSettings();
  const saveSettings = useSaveSettings();
  const [runtime, setRuntimeState] = useState<RuntimeValue>("claude");
  const [availability, setAvailabilityState] = useState<Availability>("both");

  // Seed local state once the server value loads.
  useEffect(() => {
    if (!settings) return;
    setRuntimeState(settings.runtimeDefault ?? "claude");
    setAvailabilityState(settings.codexAvailability ?? "both");
  }, [settings]);

  const changeRuntime = (next: RuntimeValue): void => {
    setRuntimeState(next);
    saveSettings.mutate({ runtimeDefault: next });
  };

  const changeAvailability = (next: Availability): void => {
    setAvailabilityState(next);
    saveSettings.mutate({ codexAvailability: next });
  };

  return (
    <section className="settings-card flex flex-col gap-2" style={settingsCardStyle} data-testid="settings-clients">
      <div className="settings-surface">
        <ClientsSettingsFields runtime={runtime} changeRuntime={changeRuntime} availability={availability} changeAvailability={changeAvailability} />
      </div>
    </section>
  );
}
