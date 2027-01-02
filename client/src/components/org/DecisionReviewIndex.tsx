import { ChevronRight } from "lucide-react";
import { useOrgChart } from "../../hooks/useOrgChart";
import { proposalTitle } from "../../lib/proposalPresentation";
import type { ProposedDecisionEntry } from "../../lib/orgDecisionsApi";
import type { EntryStatus } from "./DecisionEntryRow";

type Row={entry:ProposedDecisionEntry;status:EntryStatus;reviewId:string};
export function DecisionReviewIndex({rows,current,onSelect,compact=false}:{rows:Row[];current?:string;compact?:boolean;onSelect:(index:number)=>void}) {
  const chart=useOrgChart(false);
  const groups=new Map<string,{row:Row;index:number}[]>();
  rows.forEach((row,index)=>{const group=groups.get(row.entry.leadId)??[];group.push({row,index});groups.set(row.entry.leadId,group);});
  if(rows.length<=1)return null;
  const renderRows=(group:{row:Row;index:number}[])=><ul className="grid gap-1 pb-2">{group.map(({row,index})=><li key={row.reviewId}><button type="button" className={`flex w-full min-h-11 items-center justify-between gap-2 rounded-md px-2 text-left [overflow-wrap:anywhere] ${row.reviewId===current?"bg-[var(--color-muted-bg)]":""}`} aria-current={row.reviewId===current?"true":undefined} onClick={()=>onSelect(index)}>
      <span className="min-w-0"><strong>{proposalTitle(row.entry)}</strong>{row.status.kind==="done"&&<small className="block">Confirmed</small>}</span><ChevronRight size={16} className="shrink-0" aria-hidden="true"/>
    </button></li>)}</ul>;
  const list=<div className="decision-review-index grid max-h-[30vh] gap-2 overflow-auto pr-1 mb-3" aria-label="Proposals by assistant">{[...groups].map(([id,group])=><details key={id} className="min-w-0 rounded-lg border border-[var(--color-border)] px-3 py-1" open={compact||group.some(item=>item.row.reviewId===current)||undefined}>
    <summary className="flex items-center justify-between gap-2 cursor-pointer min-h-11 font-semibold text-sm"><span>{chart.data?.leads[id]?.name??id} <span className="font-normal">· {group.length}</span></span><ChevronRight size={16} aria-hidden="true"/></summary>
    {renderRows(group)}
  </details>)}</div>;
  return compact?<details className="decision-review-jump"><summary className="flex items-center justify-between gap-2 cursor-pointer min-h-11"><span>All proposals · {rows.length}</span><ChevronRight size={16} aria-hidden="true"/></summary><div className="max-h-[30vh] overflow-auto">{renderRows(rows.map((row,index)=>({row,index})))}</div></details>:list;
}
