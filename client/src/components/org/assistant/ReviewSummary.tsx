import { ChevronRight } from "lucide-react";
import type { DecisionReceipt } from "../useDecisionActions";
import { reviewTopicGroups, type Recommendation, type ReviewItem } from "../../../lib/learningReview";

const labels = {accept:"Accept",edit:"Edit and accept",dismiss:"Dismiss",defer:"Discuss later"} as const;
const actionable = (row:Recommendation)=>row.action==="accept"||row.action==="edit";

export function ReviewSummary({items,recommendations,selected,receipts,busy,onSelect,onChange}: {
  items:ReviewItem[]; recommendations:Recommendation[]; selected:string[];
  receipts:Record<string,DecisionReceipt>; busy:boolean;
  onSelect:(ids:string[])=>void; onChange:(rows:Recommendation[])=>void;
}) {
  const counts=Object.entries(labels).map(([key,label])=>({label,count:recommendations.filter(row=>row.action===key).length})).filter(item=>item.count>0);
  const update=(id:string,change:Partial<Recommendation>)=>onChange(recommendations.map(row=>row.id===id?{...row,...change}:row));
  const groups=reviewTopicGroups(recommendations);
  const rowFor=(row:Recommendation)=>{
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
  };
  const list=(rows:Recommendation[])=><ul className="m-0 list-none p-0 divide-y divide-[var(--color-border)]">{rows.map(rowFor)}</ul>;
  const ordered=[...groups].sort((left,right)=>Number(right.rows.some(actionable))-Number(left.rows.some(actionable)));
  return <div className="grid gap-3 min-w-0">
    <div className="grid gap-1"><strong>{items.length} {items.length===1?"proposal":"proposals"} reviewed</strong><p className="org-meta m-0">{counts.map(({label,count})=>`${count} ${label.toLowerCase()}`).join(" · ")}</p></div>
    <p className="m-0">Select what to apply. You can adjust edits and dismissal reasons before confirming.</p>
    {ordered.map((group,index)=>{
      const primary=group.rows.filter(actionable);
      const other=group.rows.filter(row=>!actionable(row));
      const available=primary.filter(row=>!receipts[row.id]).map(row=>row.id);
      const all=available.length>0&&available.every(id=>selected.includes(id));
      const title=group.title??"Individual recommendations";
      const content=<>
        {available.length>1&&<button type="button" className="btn-outline btn-row-level my-2" disabled={busy} onClick={()=>onSelect(all?selected.filter(id=>!available.includes(id)):[...new Set([...selected,...available])])}>{all?"Clear":"Select"} {available.length} proposed improvements</button>}
        {list(primary)}
        {other.length>0&&(items.length<=4&&!group.title?list(other):<details className="border-t border-[var(--color-border)]"><summary className="min-h-11 cursor-pointer content-center">Dismiss or discuss later · {other.length}</summary>{list(other)}</details>)}
      </>;
      return group.title?<details key={group.residual?"remaining":"topic:"+title} className="decision-review-jump border-b border-[var(--color-border)] min-w-0 py-1">
        <summary className="cursor-pointer min-h-11 py-2 flex items-center justify-between gap-3"><span className="min-w-0"><span role="heading" aria-level={3} className="text-base font-semibold break-words">{title}</span><span className="org-meta block">{primary.length} suggested {primary.length===1?"improvement":"improvements"} · {group.rows.length} total</span></span><ChevronRight size={16} className="shrink-0" aria-hidden="true"/></summary>{content}
      </details>:<section key={index} aria-label={title}>{content}</section>;
    })}
  </div>;
}
