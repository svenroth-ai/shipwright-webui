import { useSettings, useSaveSettings } from "../../hooks/useSettings";
import { useAssistantModelCatalogue } from "../../hooks/useAssistantModelCatalogue";
import { modelLabel } from "../../lib/chatModelNames";

export function LearningModelSettingRow() {
  const settings = useSettings();
  const save = useSaveSettings();
  const catalogue = useAssistantModelCatalogue();
  const value = settings.data?.defaultLearningModel ?? "";
  const models = catalogue.data?.models ?? [];
  return (
    <div className="flex flex-col gap-[6px]">
      <label className="font-medium settings-label" htmlFor="settings-learning-model" style={{ fontSize: 14, color: "var(--color-text)" }}>
        Default learning model
      </label>
      <select id="settings-learning-model" className="sw-select" style={{fontSize:14,minHeight:44,border:"1px solid var(--field-line)",borderRadius:"var(--radius-input, 6px)",backgroundColor:"var(--color-surface)",color:"var(--color-text)"}} value={value}
        disabled={settings.isPending || save.isPending || !catalogue.data}
        onChange={(event) => save.mutate({ defaultLearningModel: event.target.value })}>
        <option value="">Same as assistant</option>
        {models.map((id) => <option key={id} value={id}>{modelLabel(id)}</option>)}
        {value && !models.includes(value) && <option value={value}>{modelLabel(value)} (saved)</option>}
      </select>
      <span style={{ fontSize: 13, color: "var(--color-muted)" }}>
        Used when an assistant inherits the learning model. Its existing rolling budget covers learning and work together.
      </span>
      {catalogue.isError && <span role="status" style={{ fontSize: 13 }}>Learning model choices unavailable. <button type="button" className="btn-outline btn-row-level" onClick={() => void catalogue.refetch()}>Retry</button></span>}
    </div>
  );
}
