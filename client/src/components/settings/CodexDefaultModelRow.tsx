/*
 * The Codex "Default model" row. Stored like Claude's default model (`codexDefaultModel`, GET/PUT /api/settings);
 * "" stores none, so Codex uses its own. The list is the Codex CLI's own catalogue (GET /api/codex-models), asked
 * only while the card is shown. The server applies it to the Codex starts it builds (launch and fork).
 */
import { useCodexModels } from "../../hooks/useCodexModels";
import { useSaveSettings, useSettings } from "../../hooks/useSettings";
import { selectStyle } from "./CodexSettingsCardFields";

export const CODEX_DEFAULT_LABEL = "Codex's default";

export function CodexDefaultModelRow({ active }: { active: boolean }) {
  const model = useSettings().data?.codexDefaultModel ?? "";
  const save = useSaveSettings();
  const catalog = useCodexModels(active);
  const models = catalog.data?.models ?? [];
  const unlisted = model !== "" && !models.some((m) => m.slug === model);

  return (
    <div className="flex flex-col gap-[6px] settings-row--inline" data-testid="settings-codex-default-model">
      <span className="font-medium settings-label" style={{ fontSize: "14px", color: "var(--color-text)" }}>
        Default model
      </span>
      <span style={{ fontSize: "13px", color: "var(--color-muted)" }} data-settings-help="settings-codex-default-model-select">
        Used when the Command Center starts or forks a Codex task. Resuming, Codextender and Shipwright 2.0 changes do not use it.
        {catalog.data?.status === "unavailable" ? " The model list is not available right now." : ""}
      </span>
      <select
        value={model}
        onChange={(e) => save.mutate({ codexDefaultModel: e.target.value })}
        aria-label="Codex default model"
        data-testid="settings-codex-default-model-select"
        className="settings-ctl"
        style={selectStyle}
      >
        <option value="">{CODEX_DEFAULT_LABEL}</option>
        {models.map((m) => (
          <option key={m.slug} value={m.slug}>{m.display_name}</option>
        ))}
        {unlisted && <option value={model}>{model}</option>}
      </select>
    </div>
  );
}
