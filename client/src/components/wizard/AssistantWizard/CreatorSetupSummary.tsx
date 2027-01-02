import { suggestionLabels } from "../../../lib/setupSuggestions";
import { MenuSelect } from "../../common/MenuSelect";
import { useState } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { readCreatorSetup,saveCreatorSetup,type AssistantCreatorSetup } from "../../../lib/skillCreatorApi";

const fields = [
  ["name","Assistant name"],["purpose","Role and purpose"],["context","Product or work context"],
  ["permissions","Requested access"],["observation","Observation"],["outputName","Expected output"],
  ["reportsTo","Reports to"],["approver","Approver"],["skill","Skill"],
] as const;

type SetupEdit = { draftId: string; revision: number; setup: AssistantCreatorSetup };

/** The creator owns the edit and mutation across changes of presentation. */
export function useCreatorSetupDraft(draftId: string | undefined) {
  const client = useQueryClient();
  const key = ["assistant-creator-setup", draftId];
  const read = useQuery({queryKey: key, queryFn: () => readCreatorSetup(draftId!), enabled: !!draftId, retry: false});
  const [draftEdit, setDraftEdit] = useState<SetupEdit>();
  const edit = draftEdit?.draftId === draftId ? draftEdit : undefined;
  const saved = read.data?.setup ?? {};
  const current = edit?.setup ?? saved;

  function change(setup: AssistantCreatorSetup) {
    if (!draftId) return;
    const revision = edit?.revision ?? read.data?.setupRevision ?? 0;
    setDraftEdit({draftId, revision, setup: setup.mode !== saved.mode && saved.wizard ? {...setup, wizard: undefined} : setup});
  }

  const mutation = useMutation({
    mutationFn: (submitted: SetupEdit) => saveCreatorSetup(submitted.draftId, submitted.revision, submitted.setup),
    onSuccess: (result, submitted) => {
      client.setQueryData(["assistant-creator-setup", submitted.draftId], result);
      setDraftEdit(active => active === submitted ? undefined : active);
    },
  });
  const pending = mutation.variables?.draftId === draftId && mutation.isPending;
  const failed = mutation.variables?.draftId === draftId && mutation.isError;
  return {read, edit, current, saved, pending, failed, change, save: () => { if (edit && !pending) mutation.mutate(edit); }};
}

export function CreatorSetupSummary({ controller, suggestion, onContinue }: {
  controller: ReturnType<typeof useCreatorSetupDraft>;
  suggestion?: AssistantCreatorSetup;
  onContinue?: (setup: AssistantCreatorSetup) => void;
}) {
  const { read, edit, current, saved, pending, failed, change, save } = controller;
  return <section className="creator-section-stack" aria-label="Assistant setup">
    <h3>Assistant setup</h3>
    {suggestion && <button type="button" className="btn-outline" disabled={pending} onClick={()=>change({...saved,...suggestion})}>Use Claude's suggestions</button>}
    <fieldset disabled={read.isPending||read.isError||pending} className="grid gap-2">
    {fields.map(([field,label])=><label className="grid gap-1" key={field}>{label}<textarea className="org-control" rows={field==="name"?1:2} value={current[field]??""} onChange={event=>change({...current,[field]:event.target.value})} maxLength={6000}/></label>)}
    <label className="grid gap-1">Stage<MenuSelect aria-label="Stage" className="org-control" value={current.stage??"watches"} onChange={nextValue => change({...current,stage:nextValue as AssistantCreatorSetup["stage"]})}><option value="watches">Watches</option><option value="proposes">Proposes</option><option value="acts">Acts</option></MenuSelect></label>
    <label className="grid gap-1">Starting point<MenuSelect aria-label="Starting point" className="org-control" value={current.mode??"assistant"} onChange={nextValue => change({...current,mode:nextValue as AssistantCreatorSetup["mode"]})}><option value="assistant">Assistant</option><option value="watcher">Watcher</option><option value="skill">New skill</option><option value="improve">Improve skill</option><option value="learnings">From learnings</option></MenuSelect></label>
      {!!current.suggestions?.length&&<section className="grid gap-2"><h4>Setup reminders ({current.suggestions.length})</h4><p>These are reminders for later. They do not configure permissions or automation.</p><ul className="grid gap-2">{current.suggestions.map((item,index)=><li className="grid gap-1" key={`${item.target}-${index}`}><strong>{suggestionLabels[item.target]}</strong><p>{item.text}</p><button type="button" className="btn-outline justify-self-start" onClick={()=>change({...current,suggestions:current.suggestions?.filter((_,i)=>i!==index)})}>Remove reminder</button></li>)}</ul></section>}
    </fieldset>
    {read.isError||failed?<p role="alert">Could not save or load the setup. Your edits stay here. Check again before continuing.</p>:null}
    {!read.isPending && !read.isError && !pending && <p role="status">{edit ? "Save your changes to enable Continue setup. Saving only updates the draft." : "Continue to choose access and confirm creation separately."}</p>}
    <div className="flex flex-wrap gap-2"><button className="btn-outline" type="button" disabled={!edit||read.isError||read.isPending||pending} onClick={save}>Save setup</button>{onContinue&&<button type="button" className="btn-primary" disabled={!!edit||read.isPending||read.isError||pending} onClick={()=>onContinue(saved)}>Continue setup</button>}</div>
  </section>;
}
