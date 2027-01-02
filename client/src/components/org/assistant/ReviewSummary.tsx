import type { DecisionReceipt } from "../useDecisionActions";
import { reviewTopicGroups, type Recommendation, type ReviewItem } from "../../../lib/learningReview";

const labels = {accept:"Accept",edit:"Edit and accept",dismiss:"Dismiss",defer:"Discuss later"} as const;

export function ReviewSummary({items,recommendations,selected,receipts,busy,onSelect,onChange}: {
  items:ReviewItem[]; recommendations:Recommendation[]; selected:string[];
  receipts:Record<string,DecisionReceipt>; busy:boolean;
  onSelect:(ids:string[])=>void; onChange:(rows:Recommendation[])=>void;
}) {
  const counts=Object.entries(labels).map(([key,label])=>({label,count:recommendations.filter(row=>row.action===key).length})).filter(item=>item.count>0);
  const update=(id:string,change:Partial<Recommendation>)=>onChange(recommendations.map(row=>row.id===id?{...row,...change}:row));
  return <div className="grid gap-3 min-w-0">
    <div className="grid gap-1"><strong>{items.length} {items.length===1?"proposal":"proposals"} reviewed</strong><p className="org-meta m-0">{counts.map(({label,count})=>`${count} ${label.toLowerCase()}`).join(" · ")}</p></div>
    <p className="m-0">Select what to apply. You can adjust edits and dismissal reasons before confirming.</p>
    {reviewTopicGroups(recommendations).map((group,index)=><section key={index} className="grid gap-1 min-w-0" aria-label={group.title}>
      {group.title&&<h3 className="m-0 text-base font-semibold break-words">{group.title} <span className="org-meta font-normal">· {group.rows.length}</span></h3>}
      <ul className="m-0 list-none p-0 divide-y divide-[var(--color-border)]">
      {group.rows.map(row=>{
        const item=items.find(candidate=>candidate.id===row.id)!;
        const receipt=receipts[row.id];
        const editable=!busy&&!receipt;
        return <li key={row.id} className="grid gap-2 py-3">
          <div className="flex gap-3 items-start"><input type="checkbox" className="size-5 shrink-0" aria-label={row.action==="edit"?`Apply edited learning: ${row.wording??""}`:`Apply recommendation for ${item.rule}`} checked={selected.includes(row.id)} disabled={!editable||row.action==="defer"} onChange={event=>onSelect(event.target.checked?[...selected,row.id]:selected.filter(id=>id!==row.id))}/><div className="min-w-0 flex-1 grid gap-2">
            {row.action==="edit"?<><label className="grid gap-1 font-semibold">Edited wording<textarea className="org-control font-normal" rows={3} maxLength={600} value={row.wording??""} disabled={!editable} onChange={event=>update(row.id,{wording:event.target.value})}/></label><details><summary className="org-meta cursor-pointer">Original learning</summary><p className="m-0 break-words">{item.rule}</p></details></>:<strong className="break-words">{item.rule}</strong>}
            <p className="m-0 break-words"><span className="font-medium">{labels[row.action]}</span>{row.action!=="dismiss"&&<> · {row.reason}</>}</p>
            {row.action==="dismiss"&&<label className="grid gap-1">Dismissal reason<textarea className="org-control" rows={2} maxLength={320} value={row.reason} disabled={!editable} onChange={event=>update(row.id,{reason:event.target.value})}/></label>}
            <p className="org-meta m-0 break-words">Destination: {item.destination}</p>
          </div></div>
          {receipt&&<p role="status">{receipt.status.kind==="done"?receipt.learningRecovery==="pending"?"Accepted; learning recovery is pending.":"Accepted and recorded.":"Dismissed and recorded."}</p>}
        </li>;
      })}
      </ul>
    </section>)}
  </div>;
}
