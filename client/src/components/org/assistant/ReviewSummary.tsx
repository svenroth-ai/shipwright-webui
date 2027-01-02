import type { DecisionReceipt } from "../useDecisionActions";
import { DocumentMarkdown } from "../../external/SmartViewer/DocumentMarkdown";
import { reviewTopicGroups, type Recommendation, type ReviewItem } from "../../../lib/learningReview";

const labels = {accept:"Accept",edit:"Edit and accept",dismiss:"Dismiss",defer:"Discuss later"} as const;

export function ReviewSummary({items,recommendations,selected,receipts,busy,onSelect,onChange}: {
  items:ReviewItem[]; recommendations:Recommendation[]; selected:string[];
  receipts:Record<string,DecisionReceipt>; busy:boolean;
  onSelect:(ids:string[])=>void; onChange:(rows:Recommendation[])=>void;
}) {
  const counts=Object.entries(labels).map(([key,label])=>`${label}: ${recommendations.filter(row=>row.action===key).length}`);
  const update=(id:string,change:Partial<Recommendation>)=>onChange(recommendations.map(row=>row.id===id?{...row,...change}:row));
  return <div className="grid gap-3 min-w-0">
    <DocumentMarkdown isolatedSnapshot text={`**${items.length} ${items.length===1?"proposal":"proposals"} reviewed**\n\n${counts.map(count=>`- ${count}`).join("\n")}`}/>
    <p>Select the recommendations you want to apply. You can adjust the wording or dismissal reason before confirming.</p>
    {reviewTopicGroups(recommendations).map((group,index)=><section key={index} className="grid gap-1 min-w-0" aria-label={group.title}>
      {group.title&&<h3 className="m-0 text-base font-semibold break-words">{group.title} <span className="org-meta font-normal">· {group.rows.length}</span></h3>}
      <ul className="m-0 list-none p-0 divide-y">
      {group.rows.map(row=>{
        const item=items.find(candidate=>candidate.id===row.id)!;
        const receipt=receipts[row.id];
        const editable=!busy&&!receipt;
        return <li key={row.id} className="grid gap-2 py-3">
          <div className="flex gap-3 items-start"><input type="checkbox" className="size-5 shrink-0" aria-label={`Apply recommendation for ${item.rule}`} checked={selected.includes(row.id)} disabled={!editable||row.action==="defer"} onChange={event=>onSelect(event.target.checked?[...selected,row.id]:selected.filter(id=>id!==row.id))}/><div className="min-w-0"><strong>{labels[row.action]}</strong><p className="m-0 break-words">{item.rule}</p></div></div>
          <p className="org-meta m-0">Destination: {item.destination}</p>
          <p className="m-0 break-words"><strong>Why:</strong> {row.reason}</p>
          {row.action==="edit"&&<label className="grid gap-1">Edited wording<textarea className="org-control" rows={3} maxLength={600} value={row.wording??""} disabled={!editable} onChange={event=>update(row.id,{wording:event.target.value})}/></label>}
          {row.action==="dismiss"&&<label className="grid gap-1">Dismissal reason<textarea className="org-control" rows={2} maxLength={320} value={row.reason} disabled={!editable} onChange={event=>update(row.id,{reason:event.target.value})}/></label>}
          {receipt&&<p role="status">{receipt.status.kind==="done"?receipt.learningRecovery==="pending"?"Accepted; learning recovery is pending.":"Accepted and recorded.":"Dismissed and recorded."}</p>}
        </li>;
      })}
      </ul>
    </section>)}
  </div>;
}
