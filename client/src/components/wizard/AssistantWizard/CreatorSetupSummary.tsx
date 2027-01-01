import { useState } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { readCreatorSetup,saveCreatorSetup,type AssistantCreatorSetup } from "../../../lib/skillCreatorApi";

const fields = [
  ["name","Assistant name"],["purpose","Role and purpose"],["context","Product or work context"],
  ["permissions","Requested access"],["observation","Observation"],["outputName","Expected output"],
  ["reportsTo","Reports to"],["approver","Approver"],["skill","Skill"],
] as const;

export function CreatorSetupSummary({draftId,suggestion,onContinue}:{
  draftId:string;suggestion?:AssistantCreatorSetup;onContinue?:(setup:AssistantCreatorSetup)=>void;
}) {
  const client=useQueryClient();
  const key=["assistant-creator-setup",draftId];
  const read=useQuery({queryKey:key,queryFn:()=>readCreatorSetup(draftId),retry:false});
  const [edit,setEdit]=useState<AssistantCreatorSetup>();
  const [editRevision,setEditRevision]=useState<number>();
  function change(setup:AssistantCreatorSetup) {
    if (editRevision === undefined) setEditRevision(read.data?.setupRevision ?? 0);
    setEdit(setup.mode!==saved.mode && saved.wizard ? {...setup,wizard:undefined} : setup);
  }
  const saved=read.data?.setup??{};
  const current=edit??saved;
  const mutation=useMutation({
    mutationFn:(setup:AssistantCreatorSetup)=>saveCreatorSetup(draftId,editRevision??0,setup),
    onSuccess:result=>{client.setQueryData(key,result);setEdit(undefined);setEditRevision(undefined);},
  });
  return <section className="creator-section-stack" aria-label="Assistant setup">
    <h3>Assistant setup</h3>
    {suggestion && <button type="button" className="btn-outline" disabled={mutation.isPending} onClick={()=>change({...saved,...suggestion})}>Use Claude's suggestions</button>}
    <fieldset disabled={read.isPending||read.isError||mutation.isPending} className="grid gap-2">
    {fields.map(([field,label])=><label className="grid gap-1" key={field}>{label}<textarea className="org-control" rows={field==="name"?1:2} value={current[field]??""} onChange={event=>change({...current,[field]:event.target.value})} maxLength={6000}/></label>)}
    <label className="grid gap-1">Stage<select className="org-control" value={current.stage??"watches"} onChange={event=>change({...current,stage:event.target.value as AssistantCreatorSetup["stage"]})}><option value="watches">Watches</option><option value="proposes">Proposes</option><option value="acts">Acts</option></select></label>
    <label className="grid gap-1">Starting point<select className="org-control" value={current.mode??"assistant"} onChange={event=>change({...current,mode:event.target.value as AssistantCreatorSetup["mode"]})}><option value="assistant">Assistant</option><option value="watcher">Watcher</option><option value="skill">New skill</option><option value="improve">Improve skill</option><option value="learnings">From learnings</option></select></label>
    </fieldset>
    {read.isError||mutation.isError?<p role="alert">Could not save or load the setup. Your edits stay here. Check again before continuing.</p>:null}
    {!read.isPending && !read.isError && !mutation.isPending && <p role="status">{edit ? "Save your changes to enable Continue setup. Saving only updates the draft." : "Continue to choose access and confirm creation separately."}</p>}
    <div className="flex flex-wrap gap-2"><button className="btn-outline" type="button" disabled={!edit||read.isError||read.isPending||mutation.isPending} onClick={()=>mutation.mutate(current)}>Save setup</button>{onContinue&&<button type="button" className="btn-primary" disabled={!!edit||read.isPending||read.isError||mutation.isPending} onClick={()=>onContinue(saved)}>Continue setup</button>}</div>
  </section>;
}
