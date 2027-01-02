/*
 * Codex preferences card (Settings page, Clients group, AC1 + AC5; Codextender integration Part B.1). The
 * section's name stands on the page above the card; the runtime choice between clients is on ClientsSettingsCard.
 *
 * Server-backed (GET/PUT /api/settings), applied at once:
 *   - `codexIntegrationMode` — which mechanism a Codex-runtime task uses: the real `codex` CLI ("light") or the
 *     local Codextender proxy re-pointing a real `claude` process ("codextender").
 *   - `codextenderPort` — the local proxy port.
 *   - `codexDefaultModel` — the model a Codex start uses (CodexDefaultModelRow).
 */

import { Link, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { useSettings, useSaveSettings } from "../../hooks/useSettings";
import type { GlobalSettings } from "../../types/settings";
import { CodexSettingsCardFields } from "./CodexSettingsCardFields";
import { CodexDefaultModelRow } from "./CodexDefaultModelRow";
import { settingsCardStyle } from "./settingsCardStyle";

const DEFAULT_CODEXTENDER_PORT = 4000;

type IntegrationMode = NonNullable<GlobalSettings["codexIntegrationMode"]>;
type Availability = NonNullable<GlobalSettings["codexAvailability"]>;

export function CodexSettingsCard({ active = true }: { active?: boolean }) {
  const location = useLocation();
  const { data: settings } = useSettings();
  const saveSettings = useSaveSettings();

  const [integrationMode, setIntegrationModeState] = useState<IntegrationMode>("light");
  const [availability, setAvailabilityState] = useState<Availability>("both");
  const [port, setPortState] = useState<number>(DEFAULT_CODEXTENDER_PORT);

  // Seed local state once the server value loads — mirrors how
  // TerminalSettingsCard seeds from its own (client-local) source, but here
  // the source is the server, which only resolves after mount.
  useEffect(() => {
    if (!settings) return;
    setIntegrationModeState(settings.codexIntegrationMode ?? "light");
    setAvailabilityState(settings.codexAvailability ?? "both");
    setPortState(settings.codextenderPort ?? DEFAULT_CODEXTENDER_PORT);
  }, [settings]);

  const changeIntegrationMode = (next: IntegrationMode): void => {
    setIntegrationModeState(next);
    saveSettings.mutate({ codexIntegrationMode: next });
  };

  const changePort = (raw: string): void => {
    const next = Number(raw);
    // PR-review comment (iterate-2026-09-23) — a fractional or out-of-range
    // value would save but then fail every proxy request; TCP ports are
    // 1-65535 integers.
    if (!Number.isInteger(next) || next < 1 || next > 65535) return;
    setPortState(next);
    saveSettings.mutate({ codextenderPort: next });
  };

  return (
    <section
      className="settings-card flex flex-col gap-2"
      style={settingsCardStyle}
      data-testid="settings-codex"
    >
      <div className="settings-surface">
        {/* Claude only leaves no row: say where Codex is switched on again. */}
        {availability === "claude_only" && (
          <span style={{ fontSize: "13px", color: "var(--color-muted)" }}>
            Codex is switched off. Switch it on under{" "}
            <Link to="/settings/clients" replace state={location.state} className="underline">Clients</Link>.
          </span>
        )}
        <CodexSettingsCardFields
          availability={availability}
          integrationMode={integrationMode}
          changeIntegrationMode={changeIntegrationMode}
          port={port}
          changePort={changePort}
          defaultPort={DEFAULT_CODEXTENDER_PORT}
        />
        {availability !== "claude_only" && <CodexDefaultModelRow active={active} />}
      </div>
    </section>
  );
}
