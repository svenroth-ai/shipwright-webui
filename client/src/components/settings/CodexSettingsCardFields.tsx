/*
 * Presentational field list for CodexSettingsCard — split out
 * (Codextender integration Part B.1) once the card crossed the 300-line
 * guideline. Every value/handler comes from the container; this file owns
 * no state.
 */
import { RUNTIME_OPTIONS, type RuntimeValue } from "../external/RuntimeToggle";
import { SegmentedControl } from "../common/SegmentedControl";
import type { GlobalSettings } from "../../types/settings";
import { useWidthClass } from "../../hooks/useWidthClass";

type IntegrationMode = NonNullable<GlobalSettings["codexIntegrationMode"]>;
type Availability = NonNullable<GlobalSettings["codexAvailability"]>;

const selectStyle = {
  marginTop: "2px",
  alignSelf: "flex-start" as const,
  fontSize: "14px",
  padding: "6px 8px",
  color: "var(--color-text)",
  background: "var(--color-surface)",
  border: "1px solid var(--field-line)",
  borderRadius: "var(--radius-input, 6px)",
};

const numberInputStyle = {
  ...selectStyle,
  width: "100px",
};

export function CodexSettingsCardFields({
  runtime,
  changeRuntime,
  availability,
  changeAvailability,
  integrationMode,
  changeIntegrationMode,
  port,
  changePort,
  defaultPort,
}: {
  runtime: RuntimeValue;
  changeRuntime: (next: RuntimeValue) => void;
  availability: Availability;
  changeAvailability: (next: Availability) => void;
  integrationMode: IntegrationMode;
  changeIntegrationMode: (next: IntegrationMode) => void;
  port: number;
  changePort: (raw: string) => void;
  defaultPort: number;
}) {
  const phone = useWidthClass() === "compact";
  const modeSelect = (
    <select
      key="select"
      value={integrationMode}
      onChange={(e) => changeIntegrationMode(e.target.value as IntegrationMode)}
      aria-label="Codex integration mode"
      data-testid="settings-codex-integration-mode-select"
      className="settings-ctl"
      style={selectStyle}
    >
      <option value="light">Codex</option>
      <option value="codextender">Codextender</option>
    </select>
  );
  // iterate-2026-09-26-runtime-badge-and-leads-gate: moved here from every
  // individual task's Runtime field — this is a global posture of the "Codex
  // Light" mechanism, worth stating once where the mechanism is chosen, not
  // repeated on every task. Shown whenever Codex Light is active and Codex is
  // reachable at all (Claude-only makes the limitation moot).
  const limitationHint =
    integrationMode === "light" ? (
      <p
        key="hint"
        className="mt-1 text-[13px] text-[var(--color-muted)]"
        data-testid="settings-codex-light-limitation-hint"
        data-settings-help="settings-codex-integration-mode-select"
      >
        The Codex mode doesn't support campaign or multi-phase pipeline
        launches yet. Use{" "}
        {availability === "codex_only" ? "Codex" : "Claude or Codex"} over
        Codextender for those.
      </p>
    ) : null;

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

      {/* Claude only: Codex never runs, so how it runs is moot. */}
      {availability !== "claude_only" && (
      <>
        <div
          className="flex flex-col gap-[6px] settings-row--inline"
          data-testid="settings-codex-integration-mode"
        >
          <span className="font-medium settings-label" style={{ fontSize: "14px", color: "var(--color-text)" }}>
            How a Codex task actually runs
          </span>
          <span style={{ fontSize: "13px", color: "var(--color-muted)" }} data-settings-help="settings-codex-integration-mode-select">
            "Codex" runs the real Codex CLI, as a chat or in its own terminal.
            "Codextender" instead runs a normal Claude session pointed at your
            Codex-plan subscription through a local proxy you start yourself —
            same Claude/Codex UX either way, just a different setup happens in
            the background.
          </span>
          {/* Phone: the limitation explains the choice, so it stands above it. */}
          {phone ? [limitationHint, modeSelect] : [modeSelect, limitationHint]}
        </div>

        {integrationMode === "codextender" && (
          <label
            className="flex flex-col gap-[6px]"
            data-testid="settings-codextender-port"
          >
            <span className="font-medium settings-label" style={{ fontSize: "14px", color: "var(--color-text)" }}>
              Codextender proxy port
            </span>
            <span style={{ fontSize: "13px", color: "var(--color-muted)" }} data-settings-help="settings-codextender-port-input">
              The port your local Codextender proxy is listening on
              (`codextender --port {defaultPort}`).
            </span>
            <input
              type="number"
              min={1}
              value={port}
              onChange={(e) => changePort(e.target.value)}
              data-testid="settings-codextender-port-input"
              style={numberInputStyle}
            />
          </label>
        )}

      </>
      )}
    </>
  );
}
