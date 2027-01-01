import { MenuSelect } from "../../common/MenuSelect";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";
import { creatorLibrary, type CreatorLibrarySkill } from "../../../lib/skillCreatorApi";
import { OverviewRow } from "./CreatorOverview";

export function CreatorLibraryPicker({ busy, selected, attached, onSelect }: {
  busy: boolean; selected?: CreatorLibrarySkill; attached?: CreatorLibrarySkill; onSelect: (skill?: CreatorLibrarySkill) => void;
}) {
  const [browse, setBrowse] = useState(false);
  const [name, setName] = useState("");
  const [references, setReferences] = useState<string[]>([]);
  const library = useQuery({ queryKey: ["creator-library"], queryFn: creatorLibrary, enabled: browse && !selected, retry: false, gcTime: 0 });
  const skill = library.data?.skills.find(item => item.name === name);
  return <OverviewRow title="Use a Claude skill as a reference" icon={BookOpen}>
    <p>Use a skill’s instructions and optionally its reference files in this conversation. The source remains unchanged and its tools are never enabled. If you leave before sending, attach your selection again.</p>
    {selected ? <><p><strong>{selected.name}</strong> · {selected.references.length} reference files</p><p>The selected material is available in this skill workspace. You can refer to it in the conversation.</p></> : <>
      {!browse && <button type="button" className="btn-outline" disabled={busy} onClick={() => setBrowse(true)}>Browse Claude skills</button>}
      {browse && <>
        {library.isPending && <p role="status">Loading available skills…</p>}
        {library.isError && <p role="alert">Could not load Claude skills. <button type="button" className="btn-outline" disabled={busy} onClick={() => void library.refetch()}>Try again</button></p>}
        {library.data && <><label>Claude skill<MenuSelect className="org-control" aria-label="Claude skill" disabled={busy} value={name} onChange={nextValue => { setName(nextValue); setReferences([]); }}><option value="">Choose a skill</option>{library.data.skills.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}</MenuSelect></label>
          {!library.data.skills.length && <p>No local Claude skills are available.</p>}
          {skill && <><p>SKILL.md is included. Choose optional reference files.</p>{skill.references.map(ref => <label key={ref} className="org-choice creator-library-reference"><input type="checkbox" checked={references.includes(ref)} disabled={busy} onChange={event => setReferences(current => event.target.checked ? [...current, ref] : current.filter(value => value !== ref))} /><span>{ref.split("/").at(-1)}</span></label>)}</>}
          <button type="button" disabled={busy || !skill} className="btn-outline" onClick={() => skill && onSelect({ name: skill.name, references: skill.references.filter(ref => references.includes(ref)) })}>Attach skill for next message</button>
        </>}
      </>}
      {attached && <div className="creator-library-attached"><span>Attached: {attached.name}</span><button type="button" className="btn-outline" disabled={busy} onClick={() => onSelect(undefined)}>Remove</button></div>}
    </>}
  </OverviewRow>;
}
