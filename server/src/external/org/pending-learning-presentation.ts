import { readAuditLinesGuarded, type AuditLogDeps } from "./audit-log.js";
import { blockDigest } from "./proposed-line.js";
import { decisionKeyOf } from "./proposed-decision-key.js";
import type { parseProposedEntries } from "./proposed-entry-format.js";

type Entry = ReturnType<typeof parseProposedEntries>[number];
type Presentation = {title:string;why:string};
const record = (value:unknown): value is Record<string,unknown> => !!value&&typeof value==="object"&&!Array.isArray(value);
const line = (value:unknown,max:number):value is string=>typeof value==="string"&&!!value.trim()&&value.length<=max&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);

/** Advisory display only, bound to the exact block and owner. An unavailable audit leaves the original proposal intact. */
export function pendingLearningPresentation(deps:AuditLogDeps, entries:Entry[]):Record<string,Presentation> {
  const owners=new Map<string,Map<string,Entry>>();
  for(const entry of entries){
    let group=owners.get(entry.leadId);
    if(!group){group=new Map();owners.set(entry.leadId,group);}
    group.set(blockDigest(entry.block),entry);
  }
  const result:Record<string,Presentation>={};
  const perOwner=Math.min(2*1024*1024,Math.floor(16*1024*1024/Math.max(1,owners.size)));
  for(const [owner,expected] of owners){
    if(perOwner<1)break;
    const read=readAuditLinesGuarded(deps,owner,perOwner);
    if(read.status!==200)continue;
    for(const text of read.linesNewestFirst){
      if(!text.includes('"presentation"'))continue;
      let row:unknown;
      try{row=JSON.parse(text);}catch{continue;}
      if(!record(row)||row.kind!=="cli_write"||row.lead_id!==owner||!record(row.data))continue;
      const data=row.data;
      if(data.command!=="learning propose"||data.outcome!=="applied"||!record(data.records)||!record(data.detail)||!record(data.detail.presentation))continue;
      const {title,why,at,blockDigest:digest}=data.detail.presentation;
      if(typeof digest!=="string"||Object.hasOwn(result,digest)||!line(title,100)||!line(why,320))continue;
      const entry=expected.get(digest);
      if(!entry||entry.timestamp!==at||decisionKeyOf(entry.block)!==data.records.decision)continue;
      result[digest]={title,why};
    }
  }
  return result;
}
