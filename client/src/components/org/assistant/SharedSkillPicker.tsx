import { MenuSelect } from "../../common/MenuSelect";
import { useState } from "react";
import type { SharedSkillRef, SharedSkillSnapshot } from "../../../lib/sharedSkillApi";

const statusText = {
  current: "Available",
  changed: "Source changed",
  missing: "Source missing",
  ambiguous: "Source ambiguous",
  unavailable: "Could not check source",
} as const;
export function SharedSkillPicker({
  snapshot,
  selected,
  onChange,
  ownSkill,
  busy,
}: {
  snapshot: SharedSkillSnapshot;
  selected: SharedSkillRef[];
  onChange: (value: SharedSkillRef[]) => void;
  ownSkill?: string | null;
  busy?: boolean;
}) {
  const [choice, setChoice] = useState("");
  const available = snapshot.available.filter(
    (row) => row.name !== ownSkill && !selected.some((current) => current.name === row.name),
  );
  const add = () => {
    const row = available.find((row) => row.name === choice);
    if (row && selected.length < 8) {
      onChange([...selected, row]);
      setChoice("");
    }
  };
  return (
    <div className="shared-skill-picker grid gap-3">
      <p className="org-muted">
        Shared skills are read-only references. This assistant keeps its own skill and learnings. A reference
        does not give it access to other folders.
      </p>
      {selected.length === 0 && <p>No shared skills selected.</p>}
      {selected.map((row) => {
        const assigned = snapshot.assigned.find(
          (item) => item.name === row.name && item.sha256 === row.sha256,
        );
        const current = snapshot.available.find((item) => item.name === row.name);
        const status =
          assigned?.status ??
          (current?.sha256 === row.sha256 ? "current" : current ? "changed" : "unavailable");
        return (
          <div key={row.name} className="org-fieldset grid gap-1">
            <div className="org-actions justify-between">
              <strong className="break-words min-w-0">{row.name}</strong>
              <button
                type="button"
                className="btn-outline btn-row-level"
                disabled={busy}
                onClick={() => onChange(selected.filter((item) => item.name !== row.name))}
              >
                Remove
              </button>
            </div>
            <p className="org-muted">
              {statusText[status]} · Reference {row.sha256.slice(0, 8)}
            </p>
            {status === "changed" && current && current.sha256 !== row.sha256 && (
              <div>
                <p>Review the changed reference before choosing its current version.</p>
                <button
                  type="button"
                  className="btn-outline"
                  disabled={busy}
                  onClick={() => onChange(selected.map((item) => (item.name === row.name ? current : item)))}
                >
                  Select current version
                </button>
              </div>
            )}
          </div>
        );
      })}
      <label className="grid gap-1">
        Add shared skill
        <MenuSelect aria-label="Add shared skill"
          className="org-control"
          value={choice}
          disabled={busy || selected.length >= 8}
          onChange={nextValue => setChoice(nextValue)}
        >
          <option value="">Choose a skill</option>
          {available.map((row) => (
            <option key={row.name} value={row.name}>
              {row.name}
            </option>
          ))}
        </MenuSelect>
      </label>
      <button
        type="button"
        className="btn-outline"
        disabled={busy || !available.some((row) => row.name === choice) || selected.length >= 8}
        onClick={add}
      >
        Add reference
      </button>
      {snapshot.truncated && (
        <p className="org-muted">Showing available skills within the discovery limit.</p>
      )}
    </div>
  );
}
