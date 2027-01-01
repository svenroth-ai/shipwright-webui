import { useSettings, useSaveSettings } from "../../hooks/useSettings";
import { useAssistantModelCatalogue } from "../../hooks/useAssistantModelCatalogue";
import { MenuField } from "../common/MenuField";
import { modelLabel } from "../../lib/chatModelNames";

export function LearningModelSettingRow() {
  const settings = useSettings();
  const save = useSaveSettings();
  const catalogue = useAssistantModelCatalogue();
  const value = settings.data?.defaultLearningModel ?? "";
  const models = catalogue.data?.models ?? [];
  return (
    <div className="flex flex-col gap-[6px]">
      <MenuField label="Default learning model" className="org-control" value={value}
        disabled={settings.isPending || save.isPending || !catalogue.data}
        onChange={next => save.mutate({ defaultLearningModel: next })}
        options={[
          { value: "", label: "Same as assistant" },
          ...models.map(id => ({ value: id, label: modelLabel(id) })),
          ...(value && !models.includes(value) ? [{ value, label: modelLabel(value) + " (saved)" }] : []),
        ]} />
      <span style={{ fontSize: 13, color: "var(--color-muted)" }}>
        Used when an assistant inherits the learning model. Its existing rolling budget covers learning and work together.
      </span>
      {catalogue.isError && <span role="status" style={{ fontSize: 13 }}>Learning model choices unavailable. <button type="button" className="btn-outline btn-row-level" onClick={() => void catalogue.refetch()}>Retry</button></span>}
    </div>
  );
}
