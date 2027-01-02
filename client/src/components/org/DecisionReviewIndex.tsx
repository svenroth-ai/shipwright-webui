import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { assistantChatKey, listAssistantChats, type AssistantChatContext } from "../../lib/assistantChatApi";
import { buildEntryView } from "../../lib/orgProposedView";
import { parseLearningLabel } from "../../lib/orgLearningLabel";
import { normalizeLine } from "../../lib/orgProposedGrammar";
import { isLearningEntry } from "./DecisionEntryDetail";
import { pluginReviewOf } from "../../lib/orgPluginReview";
import { ChevronRight } from "lucide-react";
import { useOrgChart } from "../../hooks/useOrgChart";
import { proposalTitle } from "../../lib/proposalPresentation";
import { blockDigest } from "../../lib/orgBlockDigest";
import type { Recommendation } from "../../lib/learningReview";
import type { ProposedDecisionEntry } from "../../lib/orgDecisionsApi";
import type { EntryStatus } from "./DecisionEntryRow";

type Row={entry:ProposedDecisionEntry;status:EntryStatus;reviewId:string};
type IndexedRow={row:Row;index:number};
const waiting=(row:Row)=>!["done","rejected","resolved-elsewhere"].includes(row.status.kind);
export type SavedLearningTopics=Record<string,{title?:string;action:Recommendation["action"]}>;
function groupByTopic(rows:IndexedRow[],topics:SavedLearningTopics) {
  const groups=new Map<string,{label:string;rows:IndexedRow[];suggested:number}>();
  for(const indexed of rows){
    const topic=topics[blockDigest(indexed.row.entry.block)];
    const label=topic?.title??"Other or unclassified proposals";
    const key=topic?.title?"topic:"+topic.title:"remaining";
    const group=groups.get(key)??{label,rows:[],suggested:0};
    group.rows.push(indexed);
    if(waiting(indexed.row)&&(topic?.action==="accept"||topic?.action==="edit"))group.suggested++;
    groups.set(key,group);
  }
  return [...groups.values()].sort((a,b)=>Number(b.suggested>0)-Number(a.suggested>0));
}

function destinationOf(entry: ProposedDecisionEntry, contexts: AssistantChatContext[]) {
  if (!isLearningEntry(entry.block) || pluginReviewOf(entry)) return { key:"other", label:"Other proposals" };
  const line = buildEntryView(entry.block, entry.evidence).proposedLine;
  const parsed = line ? parseLearningLabel(normalizeLine(line)) : undefined;
  if (!parsed?.ok) return { key:"unknown", label:"Destination needs review" };
  if (parsed.label.scope === "lead") return { key:"skill", label:"This assistant’s skill" };
  if (parsed.label.scope === "all") return { key:"shared", label:"Shared profile" };
  const context = contexts.find(context => context.contextId === parsed.label.context?.contextId &&
    context.revision === parsed.label.context.revision && context.assistantIds.includes(entry.leadId));
  return context ? { key:`context:${context.contextId}`, label:context.name } : { key:"context-review", label:"Selected context · check in Edit" };
}

function groupByDestination(rows: IndexedRow[], contexts: AssistantChatContext[]) {
  const groups = new Map<string,{label:string;rows:IndexedRow[]}>();
  for (const indexed of rows) {
    const destination = destinationOf(indexed.row.entry, contexts);
    const group = groups.get(destination.key) ?? { label:destination.label, rows:[] };
    group.rows.push(indexed);
    groups.set(destination.key, group);
  }
  return [...groups.entries()].sort(([left],[right])=>Number(right==="skill")-Number(left==="skill")).map(([,group])=>group);
}
export function DecisionReviewIndex({rows,current,onSelect,compact=false,overview=false,savedTopics}:{rows:Row[];current?:string;compact?:boolean;overview?:boolean;savedTopics?:SavedLearningTopics;onSelect:(index:number)=>void}) {
  const chart=useOrgChart(false);
  const contextList=useQuery({queryKey:[...assistantChatKey,"list","",false],queryFn:()=>listAssistantChats(),retry:false,enabled:rows.some(row=>destinationOf(row.entry,[]).key==="context-review")});
  const contexts=contextList.isError?[]:contextList.data?.contexts??[];
  const groups=new Map<string,{row:Row;index:number}[]>();
  rows.forEach((row,index)=>{const group=groups.get(row.entry.leadId)??[];group.push({row,index});groups.set(row.entry.leadId,group);});
  const reviewLink=(id:string,group:{row:Row;index:number}[])=>group.some(({row})=>row.status.kind==="idle"&&isLearningEntry(row.entry.block)&&pluginReviewOf(row.entry)===null)&&<Link className="btn-outline mb-2" to={`/org/assistants/${encodeURIComponent(id)}?tab=learning&review=assistant`} state={{from:"/inbox"}}>Review with assistant</Link>;
  if(rows.length<=1)return !compact&&rows[0]?reviewLink(rows[0].entry.leadId,[{row:rows[0],index:0}]):null;
  const renderRows=(group:{row:Row;index:number}[])=><ul className="grid gap-1 pb-2">{group.map(({row,index})=><li key={row.reviewId}><button type="button" className={`flex w-full min-h-11 items-center justify-between gap-2 rounded-md px-2 text-left [overflow-wrap:anywhere] ${row.reviewId===current?"bg-[var(--color-muted-bg)]":""}`} aria-current={row.reviewId===current?"true":undefined} onClick={()=>onSelect(index)}>
      <span className="min-w-0"><strong>{proposalTitle(row.entry)}</strong>{row.status.kind==="done"&&<small className="block">Confirmed</small>}</span><ChevronRight size={16} className="shrink-0" aria-hidden="true"/>
    </button></li>)}</ul>;
  const renderDestinations=(group:IndexedRow[])=>groupByDestination(group,contexts).map(destination=><section key={destination.rows[0].row.reviewId} className="min-w-0 py-1">
    <h4 className="org-meta font-semibold px-2 py-1 break-words">{destination.label} · {destination.rows.length}</h4>
    {renderRows(destination.rows)}
  </section>);
  if(overview)return <div className="grid gap-1" role="region" aria-label={savedTopics?"Proposals by topic":"Proposals by destination"}>
    <p className="org-meta m-0">{savedTopics?"Topics from your saved review. Open a group to review individual proposals.":"Grouped by their proposed destination. Open a group to review individual proposals."}</p>
    {[...groups.values()].flatMap(group=>savedTopics?groupByTopic(group,savedTopics):groupByDestination(group,contexts)).map(destination=><details key={destination.rows[0].row.reviewId} className="decision-review-jump border-b border-[var(--color-border)]">
      <summary className="flex items-center justify-between gap-3 min-h-11 cursor-pointer"><span><strong>{destination.label}</strong> <span className="org-meta">· {destination.rows.filter(({row})=>waiting(row)).length} waiting{destination.rows.some(({row})=>!waiting(row))?` · ${destination.rows.length} total`:""}</span>{"suggested" in destination&&<small className="block org-meta">{String(destination.suggested)} suggested {destination.suggested===1?"improvement":"improvements"}</small>}</span><ChevronRight size={16} aria-hidden="true"/></summary>
      {renderRows(destination.rows)}
    </details>)}
  </div>;
  const list=<div className="decision-review-index grid max-h-[30vh] gap-2 overflow-auto pr-1 mb-3" aria-label="Proposals by assistant">{[...groups].map(([id,group])=><details key={id} className="min-w-0 rounded-lg border border-[var(--color-border)] px-3 py-1" open={compact||group.some(item=>item.row.reviewId===current)||undefined}>
    <summary className="flex items-center justify-between gap-2 cursor-pointer min-h-11 font-semibold text-sm"><span>{chart.data?.leads[id]?.name??id} <span className="font-normal">· {group.length}</span></span><ChevronRight size={16} aria-hidden="true"/></summary>
    {reviewLink(id,group)}
    {renderDestinations(group)}
  </details>)}</div>;
  return compact?<details className="decision-review-jump"><summary className="flex items-center justify-between gap-2 cursor-pointer min-h-11"><span>All proposals · {rows.length}</span><ChevronRight size={16} aria-hidden="true"/></summary><div className="max-h-[30vh] overflow-auto">{[...groups].map(([id,group])=><div key={id}>{groups.size>1&&<h3 className="font-semibold">{chart.data?.leads[id]?.name??id}</h3>}{renderDestinations(group)}</div>)}</div></details>:list;
}
